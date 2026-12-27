/**
 * The PDFs of invoices and credit notes (Task 8.2; OP-03; PRD §12; ADR 0041): drawn by the minute job, kept in the private bucket, and shown only through a
 * link that ends after a few minutes. Whoever asks for a link has been checked before (customer: `guardOwnership`, staff: login).
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { letterId } from "../lib/letter-id"
import { alertOwner } from "../lib/owner-alerts"
import { documentFiles } from "../lib/private-files"
import { creditNotePdf, invoicePdf } from "./pdf"
import { creditNoteById, invoiceById, taxDocumentsOf, type TaxDocument } from "./read"

/**
 * Sent when the PDF is in the storage, with { id, order_id }. Subscribers must bear it twice.
 * TODO(Task 10.1): the email about the order takes the invoice with it
 */
export const READY = { invoice: "invoice.ready", credit_note: "credit_note.ready" } as const
type Kind = keyof typeof READY

/** From this try on the owner is told. Then the waits are hours */
const TELL_AFTER = 5

const DOCUMENTS = `(select 'invoice' as kind, id, order_id, number_text, issued_at from invoice
  union all select 'credit_note', id, order_id, number_text, issued_at from credit_note)`

async function pdfOf(sql: Sql, kind: Kind, id: string): Promise<Buffer> {
  if (kind === "invoice") {
    const invoice = await invoiceById(sql, id)
    if (invoice) return invoicePdf(invoice)
  } else {
    const note = await creditNoteById(sql, id)
    if (note) return creditNotePdf(note)
  }
  throw new Error(`There is no ${kind} ${id}`)
}
/** "Shiva-Jewel-SJ-26-27-000042.pdf" */
export const fileNameOf = (numberText: string): string =>
  `Shiva-Jewel-${numberText.replaceAll("/", "-")}.pdf`

/** Every minute. Two runs at once are harmless: the first one to write its try has the document. Returns how many were made. */
export async function makeDocumentFiles(
  container: MedusaContainer,
  { stopAt = Date.now() + 10_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const waiting = await sql<{ kind: Kind; id: string; order_id: string; number_text: string }>(
    `select d.kind, d.id, d.order_id, d.number_text from ${DOCUMENTS} d left join tax_document_file f on f.document_id = d.id
     where f.id is null or (f.made_at is null and f.next_try_at <= now()) order by d.issued_at, d.number_text limit 100`,
  )
  let made = 0
  for (const document of waiting) {
    if (Date.now() >= stopAt) break
    const [mine] = await sql<{ id: string; key: string; tries: number }>(
      `insert into tax_document_file as f (id, kind, document_id, order_id, object_key, tries, next_try_at)
         values (?, ?, ?, ?, ?, 1, now() + interval '2 minutes')
       on conflict (document_id) where deleted_at is null do update set tries = f.tries + 1, next_try_at = now() + least(power(2, f.tries), 360) * interval '1 minute', updated_at = now()
         where f.made_at is null and f.next_try_at <= now()
       returning id, object_key as key, tries`,
      [
        letterId("tdoc"),
        document.kind,
        document.id,
        document.order_id,
        `tax-documents/${letterId("pdf")}`,
      ],
    )
    if (!mine) continue
    try {
      const pdf = await pdfOf(sql, document.kind, document.id)
      const name = fileNameOf(document.number_text)
      await documentFiles().write(mine.key, pdf, "application/pdf", name)
      await sql(
        "update tax_document_file set made_at = now(), updated_at = now() where id = ? and made_at is null",
        [mine.id],
      )
      made += 1
    } catch (error) {
      logger.error(`The PDF of ${document.number_text} is missing: ${errorNote(error)}`)
      if (mine.tries >= TELL_AFTER) {
        await alertOwner(logger, {
          severity: "warning",
          key: `tax-document:pdf:${document.id}`,
          title: "The PDF of an invoice could not be made",
          details: `${document.number_text}, tried ${mine.tries} times. The invoice itself is saved, only its file is missing. The shop tries again. Please follow runbook 12.`,
        })
      }
    }
  }
  await announce(container)
  return made
}

async function announce(container: MedusaContainer): Promise<void> {
  const sql = sqlFrom(container)
  const ready = await sql<{ id: string; kind: Kind; document_id: string; order_id: string }>(
    `select id, kind, document_id, order_id from tax_document_file where made_at is not null and announced_at is null order by made_at limit 100`,
  )
  const events = container.resolve(Modules.EVENT_BUS)
  for (const { id, kind, document_id, order_id } of ready) {
    await events.emit({ name: READY[kind], data: { id: document_id, order_id } })
    await sql(
      "update tax_document_file set announced_at = now(), updated_at = now() where id = ?",
      [id],
    )
  }
}

/** What order pages show. `ready`: the PDF can be opened */
export async function documentsWithFiles(
  sql: Sql,
  orderId: string,
): Promise<(TaxDocument & { ready: boolean })[]> {
  const [documents, made] = await Promise.all([
    taxDocumentsOf(sql, orderId),
    sql<{ id: string }>(
      "select document_id as id from tax_document_file where order_id = ? and made_at is not null",
      [orderId],
    ),
  ])
  const ready = new Set(made.map(({ id }) => id))
  return documents.map((document) => ({ ...document, ready: ready.has(document.id) }))
}

/** A link for a few minutes. Null while the PDF is still being made */
export async function documentLink(sql: Sql, documentId: string): Promise<string | null> {
  const [file] = await sql<{ key: string }>(
    "select object_key as key from tax_document_file where document_id = ? and made_at is not null",
    [documentId],
  )
  return file ? documentFiles().viewLink(file.key) : null
}

/** The PDF itself, for the evidence pack: the one that the customer has. Drawn anew when there is none yet, or when the storage doesn't answer */
export async function documentPdf(
  sql: Sql,
  { kind, id, number_text }: TaxDocument,
  logger: Logger,
): Promise<Buffer> {
  const [file] = await sql<{ key: string }>(
    "select object_key as key from tax_document_file where document_id = ? and made_at is not null",
    [id],
  )
  if (file) {
    try {
      return await documentFiles().read(file.key)
    } catch (error) {
      logger.warn(`The saved PDF of ${number_text} can't be read: ${errorNote(error)}`)
    }
  }
  return pdfOf(sql, kind, id)
}
