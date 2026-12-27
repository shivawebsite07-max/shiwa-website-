/**
 * An order as the customer saw and paid it (Task 6.5; ADR 0019, 0023, 0028). The amounts come from the snapshot and are never worked out
 * again: Medusa's own tax totals aren't rounded as ours are.
 */
import { creditIn, toPayIn, type Snapshot } from "../checkout/snapshot"
import type { Sql } from "../lib/db"
import { showDay } from "../shipping/dates"
import { orderNumber } from "./find-for-tracking"
import { canMove } from "./order-ops"
import { shownStatus, type OrderStatus, type ShownStatus } from "./moves"

export type OrderSummary = {
  order_id: string
  number: string
  status: ShownStatus
  payment_method: "online" | "cod"
  placed_at: Date | null
  grand_total_paise: number
}

type Row = {
  order_id: string
  display_id: number
  status: OrderStatus
  heldFrom: OrderStatus | null
  payment_method: "online" | "cod"
  placed_at: Date | null
  snapshot: Snapshot
}
const read = (sql: Sql, where: string, value: string) =>
  sql<Row>(
    `select s.order_id, o.display_id, s.status, s.held_from as "heldFrom", s.payment_method, s.placed_at, a.snapshot
     from order_ops s join "order" o on o.id = s.order_id and o.deleted_at is null and not o.is_draft_order
     join checkout_attempt a on a.id = s.attempt_id
     where ${where} and s.placed_at is not null order by s.placed_at desc, s.order_id limit 200`,
    [value],
  )
const short = ({ display_id, status, snapshot, heldFrom: _, ...row }: Row): OrderSummary => ({
  ...row,
  number: orderNumber(display_id),
  status: shownStatus(status),
  grand_total_paise: snapshot.grand_total_paise,
})

export const summariesOf = async (sql: Sql, customerId: string): Promise<OrderSummary[]> =>
  (await read(sql, "o.customer_id = ?", customerId)).map(short)

/** Null when there is no such order */
export async function orderSummary(sql: Sql, orderId: string) {
  const [row] = await read(sql, "s.order_id = ?", orderId)
  if (!row) return null
  const { snapshot } = row
  const { chosen_delivery: delivery } = snapshot
  return {
    ...short(row),
    /** Until it is packed (OP-04) */
    can_cancel: canMove(row, "cancelled"),
    lines: snapshot.lines.map((line) => ({
      order_line_id: line.order_line_id,
      title: line.title,
      variant_title: line.details.variant_title,
      handle: line.details.handle,
      thumbnail: line.details.thumbnail,
      quantity: line.quantity,
      unit_price_paise: line.unit_price_paise,
      line_total_paise: line.line_total_paise,
    })),
    subtotal_paise: snapshot.subtotal_paise,
    coupon: snapshot.coupon && { code: snapshot.coupon.code, label: snapshot.coupon.label },
    discount_total_paise: snapshot.discount_total_paise,
    prepaid_saving_paise: snapshot.prepaid_saving_paise,
    shipping_paise: snapshot.shipping_paise,
    gift_wrap_paise: snapshot.gift_wrap_paise,
    cod_fee_paise: snapshot.cod_fee_paise,
    /** The part that store credit has paid, and what was left to pay online or in cash */
    store_credit_paise: creditIn(snapshot),
    to_pay_paise: toPayIn(snapshot),
    /** Contained in the total */
    tax_paise: snapshot.gst.totals.tax_paise,
    delivery: delivery && { label: delivery.label, by: showDay(delivery.latest) },
  }
}
