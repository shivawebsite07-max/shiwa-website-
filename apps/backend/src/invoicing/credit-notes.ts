/**
 * A credit note for everything that goes back (Task 8.1; AD-05, T20; PRD §20; ADR 0040). Looked for every minute and not only when `refund.completed` comes, so
 * none is forgotten: a finished refund of an order with an invoice, and a cash parcel that was refused at the door, where nothing was ever paid.
 *
 * Money that never belonged to an invoice gets no note: paid twice, too late, or for a piece that was gone.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { RestList } from "../lib/rest-list"
import { financialYear, inTurn, type Clock } from "../orders/books"
import type { Piece } from "../refunds/amount"
import type { RefundReason } from "../refunds/requests"
import { readSetting } from "../settings"
import {
  creditOf,
  piecesValue,
  shareAmount,
  totalsOf,
  withoutGst,
  type CreditableLine,
  type CreditLineDraft,
  type Step,
} from "./credit"
import { insertRow } from "./issue"
import { amountInWords } from "./words"

export type CreditReason = "cancelled" | "returned" | "undelivered" | "refund" | "goodwill"

/** What a note is written for */
type Cause = {
  source: string
  orderId: string
  invoiceId: string
  amountPaise: Paise
  reason: CreditReason
  /** The request, when there is one */
  refund: {
    id: string
    /** The first request of an order that was paid in two ways: it names the pieces */
    first: string
    /** "return-<id>-<round>-<part>" for a return */
    key: string
  } | null
}

const NOTED: Partial<Record<RefundReason, CreditReason>> = {
  order_cancelled: "cancelled",
  returned: "returned",
  undelivered: "undelivered",
  // Without pieces. With them it is a "refund": something was missing or not as it should be
  goodwill: "goodwill",
}

type Row = Omit<Cause, "refund" | "reason"> & {
  reason: string
  first: string | null
  key: string | null
  refundId: string | null
}
/** Everything without its note, oldest first. Usually nothing */
async function due(sql: Sql, resting: readonly string[]): Promise<Cause[]> {
  const rows = await sql<Row>(
    `select * from (
       select 'refund:' || r.id as source, r.order_id as "orderId", i.id as "invoiceId", r.amount_paise::float8 as "amountPaise", r.reason,
         r.id as "refundId", coalesce(r.part_of, r.id) as first, coalesce(p.key, r.key) as key, r.done_at as at
       from refund_request r join invoice i on i.order_id = r.order_id left join refund_request p on p.id = r.part_of
       where r.status = 'completed' and r.reason = any(?)
       union all
       -- Made in Razorpay's dashboard: only the ledger knows it. What it was for says the order
       select 'refund:' || l.id, l.order_id, i.id, l.amount_paise::float8, case s.status when 'cancelled' then 'order_cancelled' when 'rto_received'
         then 'undelivered' else 'goodwill' end, null, null, null, l.occurred_at
       from money_ledger l join invoice i on i.order_id = l.order_id join order_ops s on s.order_id = l.order_id
       join gateway_payment g on g.payment_id = l.payment_id and g.outcome = 'accepted'
       where l.type = 'refund' and l.refund_id is null and l.reverses is null and not exists (select 1 from money_ledger x where x.reverses = l.id)
       union all
       -- Refused at the door: the part that the courier should have brought was never paid
       select 'refused:' || s.order_id, s.order_id, i.id, (i.total_paise - i.store_credit_paise)::float8, 'undelivered', null, null, null, s.updated_at
       from order_ops s join invoice i on i.order_id = s.order_id
       where s.status = 'rto_received' and s.payment_method = 'cod' and i.total_paise > i.store_credit_paise
         and not exists (select 1 from payment_balance b where b.payment_id = 'cod:' || s.order_id)
     ) d where not exists (select 1 from credit_note c where c.source = d.source) and d.source <> all(?) order by at, source limit 100`,
    [Object.keys(NOTED), [...resting]],
  )
  return rows.map(({ refundId, first, key, reason, ...row }) => ({
    ...row,
    reason: NOTED[reason as RefundReason] as CreditReason,
    refund: refundId && first && key ? { id: refundId, first, key } : null,
  }))
}

const AMOUNTS = ["taxable", "cgst", "sgst", "igst", "tax", "total"].map((name) => `${name}_paise`)

/** The lines of an invoice with what was credited before. `except`: without the notes of this refund */
async function linesOf(
  sql: Sql,
  invoiceId: string,
  except: readonly string[] = [],
): Promise<CreditableLine[]> {
  return sql<CreditableLine>(
    `select l.id, l.kind, l.order_line_id, l.description, l.hsn_sac, l.quantity, l.gst_rate_bp, ${AMOUNTS.map((name) => `l.${name}::float8 as ${name}`).join(", ")},
       (select json_build_object('quantity', coalesce(sum(c.quantity), 0), ${AMOUNTS.map((name) => `'${name}', coalesce(sum(c.${name}), 0)`).join(", ")})
        from credit_note_line c join credit_note n on n.id = c.credit_note_id where c.invoice_line_id = l.id and n.source <> all(?)) as credited
     from invoice_line l where l.invoice_id = ? order by l.position`,
    [except, invoiceId],
  )
}

type Refund = NonNullable<Cause["refund"]>
/** The pieces that this money is for, and what of each line belongs to them */
async function stepsOf(
  sql: Sql,
  { first, key }: Refund,
  lines: readonly CreditableLine[],
): Promise<{ pieces: Piece[]; steps: Step[] }> {
  const [named] = await sql<{ pieces: Piece[] }>("select pieces from refund_request where id = ?", [
    first,
  ])
  const pieces = named?.pieces ?? []
  const lineOf = (id: string) => lines.find((line) => line.order_line_id === id)
  const step = (values: readonly (readonly [string, Paise])[]): Step => {
    const all = new Map<string, Paise>()
    for (const [orderLineId, paise] of values) {
      const line = lineOf(orderLineId)
      if (line) all.set(line.id, (all.get(line.id) ?? 0) + paise)
    }
    return all
  }
  const [, returnId, round, part] = /^return-([^-]+)-(\d+)-(money|credit)/.exec(key) ?? []
  // Pieces of which a part had gone back before aren't named in the request, only here (ADR 0039)
  const rest = returnId
    ? await sql<{ line: string; paise: Paise }>(
        `select order_line_id as line, (value_paise - paid_paise)::float8 as paise from return_piece
         where return_id = ? and round = ? and result = 'passed' and paid_paise > 0 and (outcome = 'refund') = ?`,
        [returnId, Number(round), part === "money"],
      )
    : []
  if (pieces.length + rest.length === 0) return { pieces, steps: [] }
  return {
    pieces,
    steps: [
      step(
        pieces.map(({ order_line_id: id, quantity }) => {
          const line = lineOf(id)
          return [id, line ? piecesValue(line, quantity) : 0]
        }),
      ),
      step(rest.map(({ line, paise }) => [line, paise])),
      // The pieces of a line can differ by one paisa each, and which one came back first isn't always known
      step(pieces.map(({ order_line_id: id, quantity }) => [id, quantity])),
      new Map(
        lines.flatMap((line) => (line.kind === "product" ? [] : [[line.id, line.total_paise]])),
      ),
    ],
  }
}

/** What each line gets, and how many pieces of it */
async function shareOf(
  sql: Sql,
  { invoiceId, amountPaise, refund }: Cause,
  isLast: boolean,
): Promise<{ lines: CreditableLine[]; shares: Map<string, Paise>; pieces: Map<string, number> }> {
  const lines = await linesOf(sql, invoiceId)
  const wholeLines = (shares: ReadonlyMap<string, Paise>) =>
    new Map(
      lines.map(({ id, quantity, total_paise, credited }) => {
        const isDone = isLast || total_paise === credited.total_paise + (shares.get(id) ?? 0)
        return [id, isDone ? quantity - credited.quantity : 0]
      }),
    )
  if (!refund) {
    const shares = shareAmount(lines, amountPaise, [])
    return { lines, shares, pieces: wholeLines(shares) }
  }
  // An order that was paid in two ways goes back in two parts, and each has its own note. First both together, then the share of this one
  const parts = await sql<{ id: string; paise: Paise }>(
    "select id, amount_paise::float8 as paise from refund_request where id = ? or part_of = ? order by part_of nulls first, key",
    [refund.first, refund.first],
  )
  const before = await linesOf(
    sql,
    invoiceId,
    parts.map(({ id }) => `refund:${id}`),
  )
  const { pieces, steps } = await stepsOf(sql, refund, before)
  const room = before.reduce((sum, line) => sum + line.total_paise - line.credited.total_paise, 0)
  const whole = shareAmount(
    before,
    Math.min(
      room,
      parts.reduce((sum, { paise }) => sum + paise, 0),
    ),
    steps,
  )
  const ofParts = (line: CreditableLine) => {
    const old = before.find(({ id }) => id === line.id)?.credited
    return {
      paise: line.credited.total_paise - (old?.total_paise ?? 0),
      quantity: line.credited.quantity - (old?.quantity ?? 0),
    }
  }
  const mine: Step = new Map(
    lines.map((line) => [line.id, Math.max(0, (whole.get(line.id) ?? 0) - ofParts(line).paise)]),
  )
  const shares = shareAmount(lines, amountPaise, [mine])
  if (steps.length === 0) return { lines, shares, pieces: wholeLines(shares) }
  const counts = lines.map((line): [string, number] => {
    const wanted = pieces
      .filter(({ order_line_id }) => order_line_id === line.order_line_id)
      .reduce((sum, { quantity }) => sum + quantity, 0)
    const left = line.quantity - line.credited.quantity
    // A charge goes back once, with the last of its money
    const isWhole = line.total_paise === line.credited.total_paise + (shares.get(line.id) ?? 0)
    if (line.kind !== "product") return [line.id, isWhole ? left : 0]
    return [line.id, Math.max(0, Math.min(left, wanted - ofParts(line).quantity))]
  })
  return { lines, shares, pieces: new Map(counts) }
}

/** Writes the note, unless it is there. Returns its number. */
async function writeCreditNote(
  sql: Sql,
  cause: Cause,
  clock: Clock = () => new Date(),
): Promise<string | null> {
  // One after the other for each invoice, and no number is used up for a note that exists
  const [invoice] = await sql<{ total: Paise; order_number: string }>(
    "select total_paise::float8 as total, order_number from invoice where id = ? for update",
    [cause.invoiceId],
  )
  if (!invoice) throw new Error(`Invoice ${cause.invoiceId} doesn't exist`)
  // What went back with each of them. Goodwill that a later one has taken in counts once
  const notes = await sql<{ source: string; paise: Paise; reducesGst: boolean }>(
    `select source, (total_paise - goodwill_before_paise)::float8 as paise, reduces_gst as "reducesGst" from credit_note where invoice_id = ?`,
    [cause.invoiceId],
  )
  if (notes.some(({ source }) => source === cause.source)) return null

  let { reason } = cause
  if (reason === "goodwill" && cause.refund) {
    const [named] = await sql<{ pieces: Piece[] }>(
      "select pieces from refund_request where id = ?",
      [cause.refund.first],
    )
    if (named && named.pieces.length > 0) reason = "refund"
  }
  const reducesGst =
    reason !== "goodwill" || (await readSetting(sql, "invoice")).goodwill_reduces_gst
  const sumOf = (some: typeof notes): Paise => some.reduce((sum, { paise }) => sum + paise, 0)
  const isLast = sumOf(notes) + cause.amountPaise === invoice.total
  // Nothing of the sale is left. Goodwill that was paid before has left its GST alone; now the goods are back, and count with their whole value
  const goodwillBefore =
    isLast && reason !== "goodwill" ? sumOf(notes.filter((note) => !note.reducesGst)) : 0
  let drafts: CreditLineDraft[]
  if (reducesGst) {
    const whole = { ...cause, amountPaise: cause.amountPaise + goodwillBefore }
    const { lines, shares, pieces } = await shareOf(sql, whole, isLast)
    drafts = lines.flatMap((line) => {
      const total = shares.get(line.id) ?? 0
      return total === 0 ? [] : [creditOf(line, total, pieces.get(line.id) ?? 0)]
    })
  } else drafts = [withoutGst(`Goodwill for order ${invoice.order_number}`, cause.amountPaise)]

  const totals = totalsOf(drafts)
  const id = letterId("crn")
  const at = await inTurn(sql, "credit_note", clock)
  const [note] = await insertRow<{ text: string }>(
    sql,
    "credit_note",
    {
      id,
      series: financialYear(at),
      // Both are set by the database
      number: 0,
      number_text: "",
      issued_at: at,
      invoice_id: cause.invoiceId,
      order_id: cause.orderId,
      source: cause.source,
      reason,
      reduces_gst: reducesGst,
      ...totals,
      goodwill_before_paise: goodwillBefore,
      total_in_words: amountInWords(totals.total_paise),
    },
    "number_text as text",
  )
  for (const [index, line] of drafts.entries()) {
    await insertRow(sql, "credit_note_line", {
      id: letterId("crnl"),
      credit_note_id: id,
      position: index + 1,
      ...line,
    })
  }
  return note?.text ?? null
}

const failed = new RestList()
/** Every minute. Returns how many were written. */
export async function writeCreditNotes(
  container: MedusaContainer,
  { stopAt = Date.now() + 10_000 } = {},
): Promise<number> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  let written = 0
  for (const cause of await due(sqlFrom(container), failed.resting())) {
    if (Date.now() >= stopAt) break
    try {
      if (await inTransaction(container, (sql) => writeCreditNote(sql, cause))) written += 1
      failed.done(cause.source)
    } catch (error) {
      failed.failedAgain(cause.source)
      logger.error(`Credit note for ${cause.source} is missing: ${errorNote(error)}`)
      await alertOwner(logger, {
        severity: "critical",
        key: `credit-note:missing:${cause.source}`,
        title: "A credit note could not be written",
        details: `Order ${cause.orderId}, ${cause.source}. The money is on its way, only the paper is missing. The shop tries again every minute. Please follow runbook 12.`,
      })
    }
  }
  return written
}
