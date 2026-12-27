/**
 * From a hold that is paid (or ordered with cash) to an order (Task 6.5; ADR 0024, 3.3, steps C3 to C7, and section 7; ADR 0028). It can
 * stop after any step: calling it again goes on where it stopped. Nothing is ever undone, and nothing here sends money back.
 *
 * Whoever calls it has the lock of the cart (`withCartLock`).
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { issueInvoiceIfPossible } from "../invoicing/issue"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import type { Actor } from "../orders/moves"
import { OrderOpsService } from "../orders/order-ops"
import { attemptById, type Attempt } from "./attempts"
import {
  acceptedPayment,
  noteException,
  requestRefund,
  type GatewayPayment,
} from "./gateway-payments"
import {
  closeHold,
  convertHoldToOrder,
  giveBack,
  holdById,
  keepHoldForPayment,
  linesOfHold,
  type Hold,
} from "./holds"
import { linkToCart, makeOrder, recordCredit, recordPayment, type ToOrder } from "./make-order"
import { phoneHash } from "./signals"
import { creditIn, type AttemptBuyer, type Snapshot } from "./snapshot"
import { releaseCredit, spendCredit } from "./store-credit"
import { announceOrder, announceRefund } from "./tell"

type Paid = GatewayPayment & { source: string }

/** What this hold becomes an order from. Null for a hold that nobody has paid or ordered. */
async function basisOf(
  sql: Sql,
  hold: Hold,
): Promise<{ attempt: Attempt; payment: Paid | null } | null> {
  const payment = await acceptedPayment(sql, hold.id)
  if (payment?.attemptId) {
    const [more] = await sql<Pick<Paid, "source">>(
      `select source from gateway_payment where hold_id = ? and outcome = 'accepted'`,
      [hold.id],
    )
    const attempt = await attemptById(sql, payment.attemptId)
    if (!more || !attempt) throw new Error(`Payment of hold ${hold.id} has no attempt`)
    return { attempt, payment: { ...payment, ...more } }
  }
  // Cash on delivery, or store credit that pays for everything
  const [cash] = await sql<{ id: string }>(
    "select id from checkout_attempt where hold_id = ? and status = 'accepted' and provider is null",
    [hold.id],
  )
  const attempt = cash && (await attemptById(sql, cash.id))
  return attempt ? { attempt, payment: null } : null
}

/** `sold_out`: paid too late, the pieces are gone, and the refund is asked for. */
export async function finishHold(
  container: MedusaContainer,
  holdId: string,
): Promise<"confirmed" | "sold_out"> {
  const sql = sqlFrom(container)
  const hold = await holdById(sql, holdId)
  if (!hold) throw new Error(`Hold ${holdId} doesn't exist`)
  if (hold.status === "converted") {
    await announceOrder(container, holdId)
    return "confirmed"
  }
  const basis = await basisOf(sql, hold)
  if (!basis) throw new Error(`Hold ${holdId} is ${hold.status}, and nothing was paid for it`)
  const { attempt, payment } = basis
  const [kept] = await sql<{ snapshot: Snapshot; buyer: AttemptBuyer | null }>(
    "select snapshot, buyer from checkout_attempt where id = ?",
    [attempt.id],
  )
  if (!kept) throw new Error(`Attempt ${attempt.id} doesn't exist`)
  const { snapshot, buyer } = kept

  // C3. Without a buyer there is nobody to send it to: "Delete my data" or the retention rules have emptied it
  const stock = buyer ? await keepHoldForPayment(container, holdId) : "sold_out"
  if (stock === "closed") throw new Error(`Hold ${holdId} is closed, but it was paid`)
  if (stock === "sold_out" || !buyer) {
    if (!payment) throw new Error(`The order of hold ${holdId} lost its pieces`)
    await giveMoneyBack(container, hold, payment)
    return "sold_out"
  }

  const wanted: ToOrder = {
    hold,
    lines: await linesOfHold(sql, holdId),
    attempt,
    snapshot,
    buyer,
  }
  const total = await makeOrder(container, sql, wanted)
  if (payment) await recordPayment(container, sql, wanted)
  await recordCredit(container, sql, wanted)
  await linkToCart(container, wanted)
  await inTransaction(container, (tx) => makeItCount(tx, wanted, payment, total))
  await announceOrder(container, holdId)
  return "confirmed"
}

const ACTORS: Record<string, Actor["type"]> = {
  webhook: "webhook",
  client_callback: "customer",
}

/** C6: from here on it is an order. All of it, or nothing. */
async function makeItCount(
  sql: Sql,
  { hold, attempt, snapshot, buyer }: ToOrder,
  payment: Paid | null,
  medusaTotal: Paise,
): Promise<void> {
  // The database lets only one worker do this
  if (!(await convertHoldToOrder(sql, hold.id))) return
  const { orderId, cartId } = hold
  const review = snapshot.decision.reviewReasons
  const actor: Actor = { type: payment ? (ACTORS[payment.source] ?? "system") : "customer" }
  const paid = attempt.method === "online"
  await OrderOpsService.transition(sql, orderId, paid ? "paid" : "cod_placed", {
    actor,
    reason: payment
      ? `Payment ${payment.paymentId}`
      : paid
        ? "Paid with store credit"
        : "Cash on delivery",
    review,
  })
  // A cash order waits for its confirmation first: there is no move from "COD placed" to "On hold" (ADR 0024, section 5)
  if (paid && review.length > 0) {
    await OrderOpsService.transition(sql, orderId, "on_hold", {
      actor: { type: "system" },
      reason: `To check: ${review.join(", ")}`,
    })
  }
  await fixExtras(sql, cartId, orderId, snapshot, buyer)
  const amountPaise = creditIn(snapshot)
  await spendCredit(sql, { cartId, orderId, customerId: buyer.customer_id, amountPaise })
  // The order has the address and the gift card now
  await sql(
    "update checkout_attempt set buyer = null, updated_at = now() where buyer is not null and (id = ? or hold_id = ?)",
    [attempt.id, hold.id],
  )
  if (medusaTotal !== snapshot.grand_total_paise) {
    await noteException(sql, {
      type: "order_total_differs",
      reference: orderId,
      orderId,
      cartId,
      amountPaise: medusaTotal,
    })
  }
  if (!paid) return
  // Last, because everybody else who buys waits for its number. A cash order gets its invoice when it is packed
  await issueInvoiceIfPossible(sql, orderId, new Date())
}

/** Coupon and gift wrap as they were paid for, whatever a second tab has done to the cart since */
async function fixExtras(
  sql: Sql,
  cartId: string,
  orderId: string,
  snapshot: Snapshot,
  buyer: AttemptBuyer,
): Promise<void> {
  if (snapshot.coupon_id) {
    const phone = buyer.shipping_address?.phone
    await sql(
      `insert into cart_coupon (id, cart_id, promotion_id, order_id, customer_id, phone_hash) values (?, ?, ?, ?, ?, ?)
       on conflict (cart_id) where deleted_at is null do update set promotion_id = excluded.promotion_id, order_id = excluded.order_id,
         customer_id = excluded.customer_id, phone_hash = excluded.phone_hash, held_until = null, updated_at = now()`,
      [
        letterId("ccoup"),
        cartId,
        snapshot.coupon_id,
        orderId,
        buyer.customer_id,
        phone ? phoneHash(phone) : null,
      ],
    )
  } else await sql("delete from cart_coupon where cart_id = ?", [cartId])
  if (snapshot.gift_wrap) {
    await sql(
      `insert into cart_gift_wrap (id, cart_id, message) values (?, ?, ?)
       on conflict (cart_id) where deleted_at is null do update set message = excluded.message, updated_at = now()`,
      [letterId("gwrap"), cartId, buyer.gift_message],
    )
  } else await sql("delete from cart_gift_wrap where cart_id = ?", [cartId])
}

/** Paid, but the pieces are gone (T32): no order. The refund is asked for in the same step, so it can't be forgotten. */
async function giveMoneyBack(
  container: MedusaContainer,
  hold: Hold,
  { paymentId, amountPaise }: Paid,
): Promise<void> {
  await inTransaction(container, async (sql) => {
    const [changed] = await sql(
      "update gateway_payment set outcome = 'sold_out', updated_at = now() where payment_id = ? and outcome = 'accepted' returning id",
      [paymentId],
    )
    if (!changed) return
    const about = { orderId: hold.orderId, amountPaise }
    await noteException(sql, {
      type: "paid_but_sold",
      reference: paymentId,
      cartId: hold.cartId,
      ...about,
    })
    await requestRefund(sql, { reason: "paid_but_sold", paymentId, ...about })
    // `confirming`: the pieces are there, but nobody to send them to
    await closeHold(
      sql,
      hold.id,
      { actor: { type: "system" }, reason: "The payment came too late" },
      ["opening", "active", "expired", "confirming"],
    )
    await releaseCredit(sql, hold.cartId)
  })
  await giveBack(container, hold.id)
  await announceRefund(container, paymentId)
}
