/** How far the payment of a cart is, for the page that waits for it (Task 6.5; ADR 0024, 2.7). Nothing personal, no amounts. */
import type { Sql } from "../lib/db"
import { orderNumber } from "../orders/find-for-tracking"
import { RETURNED } from "./gateway-payments"

/**
 * - `none`: nobody has tapped Pay, or the cart was changed
 * - `open`: the pieces are kept until `held_until`
 * - `expired`: the time is over. Paying again starts anew
 * - `checking`: there is a payment, and the order is being made
 * - `confirmed`: there is an order
 * - `money_back`: the payment came too late, and the money goes back
 */
export type PaymentStatus = {
  state: "none" | "open" | "expired" | "checking" | "confirmed" | "money_back"
  held_until?: Date
  order?: { id: string; number: string }
  /** Pieces that were put into the cart during the payment are here */
  next_cart_id?: string | null
}

export async function paymentStatus(sql: Sql, cartId: string): Promise<PaymentStatus> {
  const [hold] = await sql<{
    status: string
    held_until: Date
    order_id: string
    display_id: number | null
    next_cart_id: string | null
    paid: boolean
    late: boolean
  }>(
    `select h.status, h.expires_at as held_until, h.order_id, h.next_cart_id,
       (select o.display_id from "order" o where o.id = h.order_id) as display_id,
       exists (select 1 from gateway_payment p where p.hold_id = h.id and p.outcome = 'accepted') as paid,
       exists (select 1 from gateway_payment p where p.hold_id = h.id and p.outcome in ${RETURNED}) as late
     from checkout_hold h where h.cart_id = ?
     -- The order first, then what isn't closed, then the newest
     order by h.status = 'converted' desc, h.status = 'closed', h.created_at desc limit 1`,
    [cartId],
  )
  if (!hold) return { state: "none" }
  if (hold.status === "converted" && hold.display_id !== null) {
    const order = { id: hold.order_id, number: orderNumber(hold.display_id) }
    return { state: "confirmed", order, next_cart_id: hold.next_cart_id }
  }
  if (hold.status === "confirming" || hold.paid) return { state: "checking" }
  if (hold.status === "closed") return { state: hold.late ? "money_back" : "none" }
  if (hold.status === "expired" || hold.held_until <= new Date()) return { state: "expired" }
  return { state: "open", held_until: hold.held_until }
}
