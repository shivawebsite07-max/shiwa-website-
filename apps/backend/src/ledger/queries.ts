/** What the ledger says (Task 7.1; PRD §11): an order's money, a customer's store credit, days and months. Days are days in India. */
import type { Sql, SqlValue } from "../lib/db"
import { fromPaise, type Paise } from "../lib/money"
import { formatIstDateTime } from "../lib/time"
import { DIRECTIONS, LEDGER_TYPES, type Direction, type LedgerType } from "./types"

const SIGNED = "(case direction when '+' then amount_paise else -amount_paise end)"
const DAY = "to_char(occurred_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')"

/** Signed sum per kind. Kinds without a row are left out. */
export type Sums = Partial<Record<LedgerType, Paise>>
const sumsOf = (rows: { type: LedgerType; paise: Paise }[]): Sums =>
  Object.fromEntries(rows.map(({ type, paise }) => [type, paise]))

/**
 * What a sum of rows brought the shop. A remittance only moves cash from the courier to the bank, and store credit is money that came in
 * before, so neither counts here.
 */
export const netOf = (sums: Sums): Paise =>
  LEDGER_TYPES.filter((type) => type !== "cod_remitted" && !type.startsWith("store_credit")).reduce(
    (sum, type) => sum + (sums[type] ?? 0),
    0,
  )

export async function orderMoney(sql: Sql, orderId: string) {
  const sums = sumsOf(
    await sql(
      `select type, sum(${SIGNED})::float8 as paise from money_ledger where order_id = ? group by type`,
      [orderId],
    ),
  )
  return {
    sums,
    net_paise: netOf(sums),
    /** Cash that the courier still has */
    courier_owes_paise: (sums.cod_receivable ?? 0) + (sums.cod_remitted ?? 0),
  }
}

/** Issued minus used */
export async function creditBalance(sql: Sql, customerId: string): Promise<Paise> {
  const [row] = await sql<{ paise: Paise }>(
    `select coalesce(sum(${SIGNED}), 0)::float8 as paise from money_ledger
     where customer_id = ? and type in ('store_credit_issued', 'store_credit_used')`,
    [customerId],
  )
  return row?.paise ?? 0
}

/** One line per day and kind, for the days `from` to `to` ("2026-12-31") */
export const dailyTotals = (sql: Sql, from: string, to: string) =>
  sql<{ day: string; type: LedgerType; count: number; paise: Paise }>(
    `select ${DAY} as day, type, count(*)::int as count, sum(${SIGNED})::float8 as paise from money_ledger
     where occurred_at >= ?::date::timestamp at time zone 'Asia/Kolkata' and occurred_at < (?::date + 1)::timestamp at time zone 'Asia/Kolkata'
     group by 1, 2 order by 1, 2`,
    [from, to],
  )

export type LedgerFilter = {
  type?: LedgerType | undefined
  order_id?: string | undefined
  payment_id?: string | undefined
  customer_id?: string | undefined
  limit: number
  offset: number
}
export function listLedger(sql: Sql, { limit, offset, ...filter }: LedgerFilter) {
  // The names come from the type above, never from a request
  const wanted = Object.entries(filter).filter(([, value]) => value !== undefined)
  const where = wanted.map(([name]) => ` and ${name} = ?`).join("")
  return sql(
    `select id, type, direction, amount_paise::float8 as amount_paise, order_id, payment_id, refund_id, customer_id, reference, created_by,
       created_by_id, reason, correlation_id, reverses, occurred_at, created_at from money_ledger
     where true${where} order by created_at desc, id limit ? offset ?`,
    [...wanted.map(([, value]) => value as SqlValue), limit, offset],
  )
}

/** Excel would run a text that starts like this as a formula */
const cell = (text: string | null): string => {
  const safe = /^[=+\-@\t\r]/.test(text ?? "") ? `'${text}` : (text ?? "")
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

type MonthRow = {
  created_at: Date
  occurred_at: Date
  type: LedgerType
  direction: Direction
  amount_paise: Paise
  number: number | null
  order_id: string | null
  payment_id: string | null
  refund_id: string | null
  reference: string
  created_by: string
  reason: string | null
}
/**
 * The month for the accountant ("2026-12"), as a sheet. A row belongs to the month in which it was written, so a month that is over never
 * changes, even when a fee of its last day arrives later. The sums per kind stand at the end.
 */
export async function monthSheet(sql: Sql, month: string): Promise<string> {
  const rows = await sql<MonthRow>(
    `select l.created_at, l.occurred_at, l.type, l.direction, l.amount_paise::float8 as amount_paise, o.display_id as number, l.order_id,
       l.payment_id, l.refund_id, l.reference, l.created_by, l.reason
     from money_ledger l left join "order" o on o.id = l.order_id and not o.is_draft_order
     where l.created_at >= ?::date::timestamp at time zone 'Asia/Kolkata'
       and l.created_at < (?::date + interval '1 month')::timestamp at time zone 'Asia/Kolkata'
     order by l.created_at, l.id`,
    [`${month}-01`, `${month}-01`],
  )
  const sums = new Map<LedgerType, Paise>()
  const lines = rows.map((row) => {
    const signed = row.direction === "+" ? row.amount_paise : -row.amount_paise
    sums.set(row.type, (sums.get(row.type) ?? 0) + signed)
    return [
      formatIstDateTime(row.created_at),
      formatIstDateTime(row.occurred_at),
      row.type,
      fromPaise(signed),
      row.number === null ? "" : String(row.number),
      ...[
        row.order_id,
        row.payment_id,
        row.refund_id,
        row.reference,
        row.created_by,
        row.reason,
      ].map(cell),
    ]
      .map((text, index) => (index < 2 ? cell(text) : text))
      .join(",")
  })
  const head =
    "Written on,Happened on,Kind,Amount (Rs),Order,Order id,Payment,Refund,Reference,By,Reason"
  const totals = (Object.keys(DIRECTIONS) as LedgerType[])
    .filter((type) => sums.has(type))
    .map((type) => `Sum,,${type},${fromPaise(sums.get(type) as Paise)},,,,,,,`)
  // The mark at the start tells Excel that the file is UTF-8
  return `\uFEFF${[head, ...lines, ...totals].join("\r\n")}\r\n`
}
