/**
 * Which parcels need an e-way bill (PRD §20: "Admin flags orders above ₹50,000"; ADR 0041). The invoice says it for good. A cash order has none before it is
 * packed, so until then the order's total is compared with the shop's setting, as `buildInvoice()` will do.
 */
import type { Sql } from "../lib/db"
import { readSetting } from "../settings"

/** For a query with the invoice as "i" and the attempt as "a". Its "?" is `ewayAbove()` */
export const NEEDS_EWAY_BILL = `coalesce(i.needs_eway_bill, (a.snapshot->>'grand_total_paise')::bigint > ?, false) as needs_eway_bill`
export const ewayAbove = async (sql: Sql): Promise<number> =>
  (await readSetting(sql, "order_checks")).eway_bill_threshold_paise

/** False for an unknown order */
export async function needsEwayBill(sql: Sql, orderId: string): Promise<boolean> {
  const [row] = await sql<{ needs_eway_bill: boolean }>(
    `select ${NEEDS_EWAY_BILL} from order_ops s left join checkout_attempt a on a.id = s.attempt_id left join invoice i on i.order_id = s.order_id
     where s.order_id = ?`,
    [await ewayAbove(sql), orderId],
  )
  return row?.needs_eway_bill ?? false
}
