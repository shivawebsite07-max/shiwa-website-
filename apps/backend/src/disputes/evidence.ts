/**
 * The evidence for a dispute (Task 7.5; PRD §11 "Admin builds the evidence pack automatically"; ADR 0038): one ZIP with a page about the order and
 * the photos and videos of its parcel and returns. The page can be printed or saved as a PDF, which is what Razorpay takes. Made when somebody asks
 * for it and saved nowhere, because it holds the buyer's name and address.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom, type Sql } from "../lib/db"
import { documentPdf, fileNameOf } from "../invoicing/files"
import { taxDocumentsOf } from "../invoicing/read"
import { errorNote } from "../lib/error-note"
import { zip, type ZipEntry } from "../lib/zip"
import { historyOf } from "../orders/order-ops"
import { orderSummary } from "../orders/summary"
import { listRefunds } from "../refunds/requests"
import { proofFilesOf, readProof, type ProofFile } from "../returns/files"
import { packedPieces } from "../returns/packing"
import { listDisputes } from "./disputes"
import { evidencePage, type EvidenceFile } from "./evidence-page"

const FOLDER = { packing: "parcel", return: "return-by-customer", qc: "return-check" } as const
/** Photos first: when a pack gets too large, videos are what is left out */
const MOST_BYTES = 1_000_000_000

const named = (files: readonly ProofFile[]): (EvidenceFile & { id: string })[] => {
  const counts: Record<string, number> = {}
  return [...files]
    .sort((a, b) => a.kind.localeCompare(b.kind))
    .map(({ id, kind, purpose, type, sentAt }) => {
      const what = `${FOLDER[purpose]}/${kind}`
      counts[what] = (counts[what] ?? 0) + 1
      const ending = type.split("/")[1] === "jpeg" ? "jpg" : (type.split("/")[1] ?? "bin")
      return {
        id,
        kind,
        purpose,
        sentAt,
        name: `${what}-${counts[what]}.${ENDINGS[type] ?? ending}`,
      }
    })
}
const ENDINGS: Record<string, string> = { "video/quicktime": "mov" }

type Buyer = {
  name: string
  phone: string | null
  email: string | null
  address: string
}
const buyerOf = async (sql: Sql, orderId: string): Promise<Buyer | undefined> =>
  (
    await sql<Buyer>(
      `select trim(concat_ws(' ', a.first_name, a.last_name)) as name, a.phone, o.email,
         concat_ws(', ', nullif(a.address_1, ''), nullif(a.address_2, ''), nullif(a.city, ''), nullif(a.province, ''), nullif(a.postal_code, '')) as address
       from "order" o left join order_address a on a.id = o.shipping_address_id where o.id = ?`,
      [orderId],
    )
  )[0]

/** Everything that the page shows. Null for an unknown order */
export async function evidenceOf(sql: Sql, orderId: string) {
  const order = await orderSummary(sql, orderId)
  if (!order) return null
  const all = { limit: 200, offset: 0 }
  const [
    buyer,
    history,
    payments,
    packed,
    [packing],
    messages,
    refunds,
    returns,
    disputes,
    files,
    documents,
  ] = await Promise.all([
    buyerOf(sql, orderId),
    historyOf(sql, orderId),
    sql<{ payment_id: string; method: string | null; amount_paise: number; created_at: Date }>(
      `select payment_id, method, amount_paise::float8 as amount_paise, created_at from gateway_payment where order_id = ? order by created_at, id`,
      [orderId],
    ),
    packedPieces(sql, orderId),
    sql<{ packed_at: Date }>("select packed_at from packing_record where order_id = ?", [orderId]),
    sql<{
      event: string
      channel: string
      to_masked: string
      status: string
      sent_at: Date | null
    }>(
      `select event, channel, to_masked, status, sent_at from message_log where order_id = ? order by created_at, id`,
      [orderId],
    ),
    listRefunds(sql, { status: "all", order_id: orderId }, all) as unknown as Promise<RefundLine[]>,
    sql<ReturnLine>(
      `select r.number, r.status, r.created_at, r.refuse_reason, string_agg(p.reason || ' → ' || p.outcome || coalesce(', check ' || p.result, ''), '; ' order by p.id) as pieces
         from return_request r join return_piece p on p.return_id = r.id where r.order_id = ? group by r.id order by r.number`,
      [orderId],
    ),
    listDisputes(sql, { state: "all", order_id: orderId }, all),
    proofFilesOf(sql, orderId),
    taxDocumentsOf(sql, orderId),
  ])
  return {
    order,
    buyer,
    history,
    payments,
    packed,
    packedAt: packing?.packed_at ?? null,
    messages,
    refunds,
    returns,
    disputes,
    documents,
    files: named(files),
  }
}
export type Evidence = NonNullable<Awaited<ReturnType<typeof evidenceOf>>>
type RefundLine = {
  amount_paise: number
  status: string
  way: string | null
  gateway_refund_id: string | null
  utr: string | null
  done_at: Date | null
}
type ReturnLine = {
  number: number
  status: string
  created_at: Date
  refuse_reason: string | null
  pieces: string
}

/** The pack, piece by piece, for the answer of a route. Null for an unknown order. Who downloads it is in the log. */
export async function evidencePack(
  container: MedusaContainer,
  orderId: string,
  by: string,
): Promise<{ name: string; parts: AsyncGenerator<Buffer> } | null> {
  const found = await evidenceOf(sqlFrom(container), orderId)
  if (!found) return null
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  logger.info(`The evidence of order ${orderId} was downloaded by ${by}`)
  return {
    name: `evidence-${found.order.number}.zip`,
    parts: zip(entriesOf(sqlFrom(container), found, logger)),
  }
}

async function* entriesOf(sql: Sql, found: Evidence, logger: Logger): AsyncGenerator<ZipEntry> {
  yield { name: "order.html", read: () => Buffer.from(evidencePage(found, new Date())) }
  const missing: string[] = []
  // Drawn again from what is saved, so they are here also when the storage isn't
  for (const document of found.documents) {
    const name = `invoice/${fileNameOf(document.number_text)}`
    try {
      const pdf = await documentPdf(sql, document)
      yield { name, read: () => pdf }
    } catch (error) {
      logger.error(`${document.number_text} isn't in the evidence: ${errorNote(error)}`)
      missing.push(name)
    }
  }
  let size = 0
  for (const { id, name } of found.files) {
    // Read here and not by the ZIP: one file that is gone must not spoil the rest
    const bytes = size < MOST_BYTES ? await readOne(id, logger) : null
    if (!bytes) {
      missing.push(name)
      continue
    }
    size += bytes.length
    yield { name, read: () => bytes }
  }
  if (missing.length > 0) {
    const text = `These files could not be put into this pack. Open them in the shop's admin instead:\n${missing.join("\n")}\n`
    yield { name: "missing.txt", read: () => Buffer.from(text) }
  }
}

async function readOne(id: string, logger: Logger): Promise<Buffer | null> {
  try {
    return await readProof(id)
  } catch (error) {
    logger.error(`Proof file ${id} isn't in the evidence: ${errorNote(error)}`)
    return null
  }
}
