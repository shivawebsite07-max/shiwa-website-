/** Orders with our own status, for the staff (Task 6.5; OP-01, AD-17). The pages come in Phase 11. No names or addresses in the list. */
import type { Snapshot } from "../checkout/snapshot"
import type { Sql } from "../lib/db"
import { listDisputes } from "../disputes/disputes"
import { ewayAbove, NEEDS_EWAY_BILL } from "../invoicing/eway"
import { taxDocumentsOf } from "../invoicing/read"
import { orderMoney } from "../ledger/queries"
import { listRefunds } from "../refunds/requests"
import { orderNumber } from "./find-for-tracking"
import type { OrderStatus } from "./moves"
import { historyOf } from "./order-ops"

export type StaffFilter = {
  status?: OrderStatus | undefined
  /** Only orders that somebody must still look at */
  to_check?: boolean | undefined
  limit: number
  offset: number
}

const FROM = `from order_ops s left join "order" o on o.id = s.order_id left join checkout_attempt a on a.id = s.attempt_id
  left join invoice i on i.order_id = s.order_id`
/** Begins with the "?" of the e-way bill */
const COLUMNS = `${NEEDS_EWAY_BILL}, s.order_id, o.display_id, s.status, s.payment_method, s.review_reasons, s.review_cleared_at, s.review_cleared_by,
  s.placed_at, s.created_at, (a.snapshot->>'grand_total_paise')::float8 as total_paise, a.amount_paise::float8 as to_pay_paise`
type Row = { order_id: string; display_id: number | null; status: OrderStatus }
const named = <T extends Row>({ display_id, ...row }: T) => ({
  ...row,
  number: display_id === null ? null : orderNumber(display_id),
})

export async function listOrderOps(sql: Sql, { status, to_check, limit, offset }: StaffFilter) {
  const where = `(?::text is null or s.status = ?) and (? = false or (s.review_reasons <> '[]'::jsonb and s.review_cleared_at is null
    and s.status not in ('cancelled', 'closed')))`
  const values = [status ?? null, status ?? null, to_check ?? false]
  const rows = await sql<Row>(
    `select ${COLUMNS} ${FROM} where ${where} order by s.created_at desc, s.order_id limit ? offset ?`,
    [await ewayAbove(sql), ...values, limit, offset],
  )
  const [all] = await sql<{ count: number }>(
    `select count(*)::int as count ${FROM} where ${where}`,
    values,
  )
  return { orders: rows.map(named), count: all?.count ?? 0 }
}

export async function readOrderOps(sql: Sql, orderId: string) {
  const [row] = await sql<Row & { snapshot: Snapshot | null }>(
    `select ${COLUMNS}, a.snapshot ${FROM} where s.order_id = ?`,
    [await ewayAbove(sql), orderId],
  )
  if (!row) return null
  const [history, ledger, money, payments, refunds, disputes, documents, [cancellation]] =
    await Promise.all([
      historyOf(sql, orderId),
      sql(
        "select type, direction, amount_paise::float8 as amount_paise, reference, occurred_at from money_ledger where order_id = ? order by created_at, id",
        [orderId],
      ),
      orderMoney(sql, orderId),
      sql(
        `select payment_id, method, amount_paise::float8 as amount_paise, outcome, source, created_at from gateway_payment
       where order_id = ? order by created_at, id`,
        [orderId],
      ),
      listRefunds(sql, { status: "all", order_id: orderId }, { limit: 100, offset: 0 }),
      listDisputes(sql, { state: "all", order_id: orderId }, { limit: 100, offset: 0 }),
      taxDocumentsOf(sql, orderId),
      sql("select code, note, created_at from order_cancellation where order_id = ?", [orderId]),
    ])
  return {
    ...named(row),
    invoice_number: documents.find(({ kind }) => kind === "invoice")?.number_text ?? null,
    tax_documents: documents,
    cancellation: cancellation ?? null,
    history,
    payments,
    refunds,
    disputes,
    ledger,
    money,
  }
}
