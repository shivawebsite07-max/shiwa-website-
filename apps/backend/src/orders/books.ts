/** The invoice numbers (Task 6.5; PRD §13; rule 5; ADR 0028). They only ever get new rows. The ledger: src/ledger. */
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"

/** India's financial year, April to March, as in the invoice number: "26-27". By the clock in India. */
export function financialYear(at: Date): string {
  const [year, month] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  })
    .format(at)
    .split("-")
    .map(Number) as [number, number]
  const start = month >= 4 ? year : year - 1
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`
}

/** "SJ/26-27/000001" (docs/decisions.md, Q5): at most 16 characters, as GST asks */
export const invoiceNumberText = (series: string, number: number): string =>
  `SJ/${series}/${String(number).padStart(6, "0")}`

/** Asked for the time only when it counts. Tests have their own */
export type Clock = () => Date
/**
 * Whoever takes a number waits here for the others, until their transaction ends, and only then looks at the clock. So a later number never has an
 * earlier date, also at the end of a month (ADR 0040, 5).
 */
export async function inTurn(
  sql: Sql,
  kind: "invoice" | "credit_note",
  clock: Clock,
): Promise<Date> {
  await sql("select pg_advisory_xact_lock(hashtextextended(?, 0))", [`numbers:${kind}`])
  return clock()
}

type Taken = { series: string; number: number; at: Date }
/**
 * Takes the next number for this order, or gives back the one it has. Only `issueInvoice()` (src/invoicing) calls it, because the database refuses a number
 * without its invoice. Call it last in the transaction that makes the order count: others wait for the series until that ends, and if it fails, the
 * number isn't used up.
 */
export async function reserveInvoiceNumber(
  sql: Sql,
  orderId: string,
  clock: Clock,
): Promise<Taken> {
  const [known] = await sql<Taken>(
    "select series, number, created_at as at from invoice_number where order_id = ?",
    [orderId],
  )
  if (known) return known
  const at = await inTurn(sql, "invoice", clock)
  const [taken] = await sql<Omit<Taken, "at">>(
    "insert into invoice_number (id, order_id, series, number) values (?, ?, ?, 0) returning series, number",
    [letterId("inum"), orderId, financialYear(at)],
  )
  return { ...(taken as Omit<Taken, "at">), at }
}
