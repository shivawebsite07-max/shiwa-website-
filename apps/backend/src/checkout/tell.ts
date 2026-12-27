/**
 * What happens once an order counts, or once money goes back (Tasks 6.5 and 6.6, step C7; T29 to T32; ADR 0024, 3.3; ADR 0028): messages,
 * alerts, and a new cart for what isn't in the order. If it stops halfway, the minute job does it again: every message has its own key, so
 * nobody gets one twice.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createCartWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { parseIndianMobile } from "../lib/phone"
import { queueMessage } from "../messaging/queue"
import type { TemplateName, TemplateParams } from "../messaging/templates"
import { needsEwayBill } from "../invoicing/eway"
import { giveApologyCoupon } from "../offers/apology"
import { orderNumber } from "../orders/find-for-tracking"
import { showDay } from "../shipping/dates"
import { paymentById, RETURNED, type Returned } from "./gateway-payments"
import { showOrder } from "./make-order"
import { toPayIn, type Snapshot } from "./snapshot"

/** Emitted when an order counts, with { id }. Subscribers must bear it twice. */
export const ORDER_CONFIRMED = "order.confirmed"
export const COD_PLACED = "cod.placed"

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

export type Contact = { name: string | null; email: string | null; phone: string | null }

/** To the email address and to the phone number on WhatsApp, whichever there are. `key` names what it is about. */
export async function tellCustomer<Name extends TemplateName>(
  container: MedusaContainer,
  { email, phone }: Contact,
  message: {
    event: string
    template: Name
    params: TemplateParams<Name>
    key: string
    orderId?: string
    /** Not sent after this moment */
    expiresAt?: Date
  },
): Promise<void> {
  const { key, ...about } = message
  const mobile = parseIndianMobile(phone ?? "")
  if (email) {
    const to = email.trim().toLowerCase()
    await queueMessage(container, {
      ...about,
      channel: "email",
      to,
      idempotencyKey: `${key}:email`,
    })
  }
  if (mobile) {
    await queueMessage(container, {
      ...about,
      channel: "whatsapp",
      to: mobile,
      idempotencyKey: `${key}:whatsapp`,
    })
  }
}

/** Fits every message: one line, not too long, never empty */
export const callName = (name: string | null): string =>
  (name ?? "")
    .replace(/\p{Cc}/gu, " ")
    .trim()
    .slice(0, 60)
    .trim() || "there"

export async function contactOfOrder(
  sql: Sql,
  orderId: string,
): Promise<(Contact & { number: string }) | undefined> {
  const [row] = await sql<Contact & { display_id: number }>(
    `select o.display_id, o.email, a.phone, a.first_name as name from "order" o
     left join order_address a on a.id = o.shipping_address_id where o.id = ?`,
    [orderId],
  )
  return row && { ...row, number: orderNumber(row.display_id) }
}

export const deliveryText = (snapshot: Snapshot): string =>
  snapshot.chosen_delivery ? showDay(snapshot.chosen_delivery.latest) : "we will tell you soon"

export async function announceOrder(container: MedusaContainer, holdId: string): Promise<void> {
  const sql = sqlFrom(container)
  const [due] = await sql<{ orderId: string; cartId: string; nextCartId: string | null }>(
    `select order_id as "orderId", cart_id as "cartId", next_cart_id as "nextCartId" from checkout_hold
     where id = ? and status = 'converted' and announced_at is null`,
    [holdId],
  )
  if (!due) return
  const { orderId, cartId } = due
  await showOrder(container, sql, orderId)
  const contact = await contactOfOrder(sql, orderId)
  const [order] = await sql<{
    method: "online" | "cod"
    reasons: string[]
    snapshot: Snapshot
  }>(
    `select o.payment_method as method, o.review_reasons as reasons, a.snapshot from order_ops o
     join checkout_attempt a on a.id = o.attempt_id where o.order_id = ?`,
    [orderId],
  )
  if (!contact || !order) throw new Error(`Order ${orderId} isn't complete`)
  const { snapshot, method, reasons } = order
  await tellCustomer(container, contact, {
    event: method === "online" ? ORDER_CONFIRMED : COD_PLACED,
    template: method === "online" ? "order_confirmed" : "cod_placed",
    params: {
      name: callName(contact.name),
      number: contact.number,
      // What was paid in all, or what the courier will ask for
      amount_paise: method === "online" ? snapshot.grand_total_paise : toPayIn(snapshot),
      delivery: deliveryText(snapshot),
    },
    // The hold has only letters in its id. A key may not have ten digits in a row
    key: `order-placed:${holdId}`,
    orderId,
  })
  await container
    .resolve(Modules.EVENT_BUS)
    .emit({ name: method === "online" ? ORDER_CONFIRMED : COD_PLACED, data: { id: orderId } })
  if (reasons.length > 0) {
    await alertOwner(loggerOf(container), {
      severity: "warning",
      key: `order:review:${orderId}`,
      title: `Order ${contact.number} must be checked before it is packed`,
      details: `Reasons: ${reasons.join(", ")}. Amount: ${formatINR(snapshot.grand_total_paise)}.`,
    })
  }
  if (await needsEwayBill(sql, orderId)) {
    await alertOwner(loggerOf(container), {
      severity: "warning",
      key: `order:eway:${orderId}`,
      title: `The parcel of order ${contact.number} needs an e-way bill`,
      details: `Amount: ${formatINR(snapshot.grand_total_paise)}. Please make the e-way bill on ewaybillgst.gov.in before the parcel leaves the shop. The courier asks for its number.`,
    })
  }
  const [differs] = await sql(
    "select 1 from checkout_exception where type = 'order_total_differs' and reference = ?",
    [orderId],
  )
  if (differs) {
    await alertOwner(loggerOf(container), {
      severity: "critical",
      key: `order:total:${orderId}`,
      title: `Medusa shows another total for order ${contact.number}`,
      details: "Our own amounts are right, and the customer paid them. Please tell the developer.",
    })
  }
  await closeCart(container, sql, { holdId, cartId, nextCartId: due.nextCartId }, snapshot)
  await sql("update checkout_hold set announced_at = now(), updated_at = now() where id = ?", [
    holdId,
  ])
}

/** One cart, one order (ADR 0024, 2.2): the cart is closed, and what was put in during the payment goes to a new one. */
async function closeCart(
  container: MedusaContainer,
  sql: Sql,
  { holdId, cartId, nextCartId }: { holdId: string; cartId: string; nextCartId: string | null },
  snapshot: Snapshot,
): Promise<void> {
  const [cart] = await sql<{
    region_id: string
    sales_channel_id: string
    customer_id: string | null
    email: string | null
  }>(
    "select region_id, sales_channel_id, customer_id, email from cart where id = ? and completed_at is null and deleted_at is null",
    [cartId],
  )
  if (!cart) return
  if (!nextCartId) {
    const items = await leftOver(sql, cartId, snapshot)
    if (items.length > 0) {
      try {
        const { result } = await createCartWorkflow(container).run({
          input: {
            region_id: cart.region_id,
            sales_channel_id: cart.sales_channel_id,
            ...(cart.customer_id ? { customer_id: cart.customer_id } : {}),
            ...(cart.email ? { email: cart.email } : {}),
            items,
          },
        })
        await sql("update checkout_hold set next_cart_id = ? where id = ?", [result.id, holdId])
      } catch (error) {
        // For example sold out by now. The order is what counts
        loggerOf(container).warn(
          `Hold ${holdId}: no new cart for the other pieces: ${errorNote(error)}`,
        )
      }
    }
  }
  await container.resolve(Modules.CART).updateCarts(cartId, { completed_at: new Date() })
}

async function leftOver(
  sql: Sql,
  cartId: string,
  snapshot: Snapshot,
): Promise<{ variant_id: string; quantity: number }[]> {
  const inCart = await sql<{ variant_id: string; quantity: number }>(
    `select variant_id, sum(quantity)::int as quantity from cart_line_item
     where cart_id = ? and deleted_at is null and variant_id is not null group by variant_id order by variant_id`,
    [cartId],
  )
  return inCart.flatMap(({ variant_id, quantity }) => {
    const bought = snapshot.lines
      .filter((line) => line.variant_id === variant_id)
      .reduce((sum, line) => sum + line.quantity, 0)
    return quantity > bought ? [{ variant_id, quantity: quantity - bought }] : []
  })
}

/** Tells customer and owner that a payment goes back (T30, T32). For a piece that was sold, with the coupon that says sorry. */
export async function announceRefund(container: MedusaContainer, paymentId: string): Promise<void> {
  const sql = sqlFrom(container)
  const [due] = await sql<{ id: string; orderId: string; attemptId: string }>(
    `select id, order_id as "orderId", attempt_id as "attemptId" from gateway_payment
     where payment_id = ? and outcome in ${RETURNED} and announced_at is null`,
    [paymentId],
  )
  if (!due) return
  const payment = await paymentById(sql, paymentId)
  if (!payment) throw new Error(`Payment ${paymentId} doesn't exist`)
  const why = payment.outcome as Returned
  const contact = await contactOfRefund(sql, due)
  if (contact) {
    const coupon = why === "sold_out" ? await giveApologyCoupon(container, paymentId) : null
    await tellCustomer(container, contact, {
      event: why === "duplicate" ? "payment.duplicate" : "payment.late",
      template: "payment_returned",
      params: {
        name: callName(contact.name),
        amount_paise: payment.amountPaise,
        why,
        coupon,
      },
      key: `payment-returned:${due.id}`,
    })
  }
  await alertOwner(loggerOf(container), {
    severity: "info",
    key: `payment:refund:${paymentId}`,
    title: SEND_BACK[why],
    details: refundHint(paymentId, payment.amountPaise),
  })
  await sql("update gateway_payment set announced_at = now(), updated_at = now() where id = ?", [
    due.id,
  ])
}

const SEND_BACK: Record<Returned, string> = {
  duplicate: "A customer has paid twice: one payment goes back",
  sold_out: "A payment came too late and the piece is sold: the money goes back",
  too_late: "A payment was started after its order had closed: the money goes back",
  coupon_used: "A payment came late and its coupon was used up by then: the money goes back",
  credit_used: "A payment came late and its store credit was used up by then: the money goes back",
}

export const refundHint = (paymentId: string, amount: Paise): string =>
  `Payment ${paymentId}, ${formatINR(amount)}. The shop sends it back by itself, you don't need to do anything. If that fails, you hear of it.`

export async function contactOfRefund(
  sql: Sql,
  { orderId, attemptId }: { orderId: string | null; attemptId: string | null },
): Promise<Contact | null> {
  const order = orderId ? await contactOfOrder(sql, orderId) : null
  if (order) return order
  if (!attemptId) return null
  const [buyer] = await sql<Contact>(
    `select buyer->>'email' as email, buyer->'shipping_address'->>'phone' as phone, buyer->'shipping_address'->>'first_name' as name
     from checkout_attempt where id = ? and buyer is not null`,
    [attemptId],
  )
  return buyer ?? null
}

const ODD = {
  unknown: {
    title: "A payment at Razorpay belongs to no order of the shop",
    details:
      "Nothing was changed. Look it up in Razorpay's dashboard: was it a payment link or a test?",
  },
  mismatch: {
    title: "A payment doesn't fit its order: other amount or currency, or partly sent back",
    details: "No order was made and no money was sent back. Please decide in Razorpay's dashboard.",
  },
}

export async function warnAboutPayment(
  container: MedusaContainer,
  paymentId: string,
  outcome: "unknown" | "mismatch",
): Promise<void> {
  const text = ODD[outcome]
  await alertOwner(loggerOf(container), {
    severity: outcome === "unknown" ? "warning" : "critical",
    key: `payment:${outcome}:${paymentId}`,
    title: text.title,
    details: `Payment ${paymentId}. ${text.details}`,
  })
}
