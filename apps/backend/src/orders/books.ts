/** The ledger and the invoice numbers (Task 6.5; PRD §11, §13; rule 5; ADR 0028). Both only ever get new rows. */
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, type Paise } from "../lib/money"

export type LedgerEntry = {
  type: "payment_captured"
  amountPaise: Paise
  orderId: string | null
  /** Counts once per type */
  reference: string
  occurredAt: Date
}

/** Writing the same movement again changes nothing. False: it was there already. */
export async function writeLedger(sql: Sql, entry: LedgerEntry): Promise<boolean> {
  const rows = await sql(
    `insert into money_ledger (id, type, amount_paise, order_id, reference, occurred_at) values (?, ?, ?, ?, ?, ?)
     on conflict (type, reference) do nothing returning id`,
    [
      letterId("mled"),
      entry.type,
      assertPaise(entry.amountPaise),
      entry.orderId,
      entry.reference,
      entry.occurredAt,
    ],
  )
  return rows.length > 0
}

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

/**
 * Takes the next number for this order, or gives back the one it has. Call it last in the transaction that makes the order count: others wait
 * for the series until that ends, and if it fails, the number isn't used up.
 */
export async function reserveInvoiceNumber(sql: Sql, orderId: string, at: Date): Promise<string> {
  type Row = { series: string; number: number }
  const [known] = await sql<Row>("select series, number from invoice_number where order_id = ?", [
    orderId,
  ])
  if (known) return invoiceNumberText(known.series, known.number)
  const [taken] = await sql<Row>(
    "insert into invoice_number (id, order_id, series, number) values (?, ?, ?, 0) returning series, number",
    [letterId("inum"), orderId, financialYear(at)],
  )
  const { series, number } = taken as Row
  return invoiceNumberText(series, number)
}
