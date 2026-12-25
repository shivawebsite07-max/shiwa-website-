/**
 * The one way from a payment to an order (rule 3; Tasks 6.5 and 6.6; T09, T11, T30 to T33; ADR 0024, section 3; ADR 0028). Webhook, browser
 * and the 15-minute check only bring a payment id; what counts is what Razorpay answers now. Calling it twice changes nothing the second
 * time.
 *
 * Whoever has paid gets the order: switches, ended coupons and changed prices aren't looked at here.
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { judgePayment, razorpayFrom, type RazorpayPayment, type Verdict } from "../lib/razorpay"
import { SYSTEM } from "../orders/moves"
import { noteOrderToPay } from "../orders/order-ops"
import { getSetting } from "../settings"
import { attemptByGatewayOrder, type Attempt } from "./attempts"
import { finishHold } from "./finish-order"
import {
  noteException,
  paymentById,
  requestRefund,
  savePayment,
  type GatewayPayment,
  type Source,
} from "./gateway-payments"
import {
  closeHold,
  giveBack,
  giveBackLocked,
  holdById,
  holdOfCart,
  keepHoldLocked,
  linesOfHold,
  newHold,
  type Hold,
} from "./holds"
import { LockBusy, withCartLock, withStockLocks } from "./stock"
import { announceRefund, warnAboutPayment } from "./tell"
import { TryLater } from "./try-later"

export { TryLater } from "./try-later"

/**
 * - `confirmed`: there is an order for it, new or since the last time
 * - `duplicate`: this cart has its order already. The money goes back
 * - `sold_out`: it came too late and the pieces are gone. The money goes back
 * - `too_late`: it was started after the order had closed. The money goes back, also if the pieces are still there (decision 9)
 * - `unknown`: money for an order that isn't ours
 */
export type ConfirmResult =
  Exclude<Verdict, "paid"> | "unknown" | "confirmed" | "duplicate" | "sold_out" | "too_late"

export async function confirmOrderFromPayment(
  container: MedusaContainer,
  paymentId: string,
  source: Source,
): Promise<ConfirmResult> {
  const client = razorpayFrom(process.env)
  if (!client) throw new TryLater("Razorpay's keys are not set")
  const payment = await client.payment(paymentId)
  const sql = sqlFrom(container)
  const attempt = payment.order_id ? await attemptByGatewayOrder(sql, payment.order_id) : undefined
  if (!attempt?.gatewayOrderId) {
    // Somebody else's payment that isn't finished doesn't concern us
    if (payment.status !== "captured") return "unknown"
    await noteOdd(container, payment, undefined, source)
    return "unknown"
  }
  const verdict = judgePayment(payment, {
    gatewayOrderId: attempt.gatewayOrderId,
    amountPaise: attempt.amountPaise,
  })
  // Decided before. If a part of it has been sent back since, that changes nothing here
  const known = verdict === "mismatch" ? await paymentById(sql, payment.id) : undefined
  const decided = known !== undefined && known.outcome !== "mismatch"
  if (verdict === "mismatch" && !decided) await noteOdd(container, payment, attempt, source)
  if (verdict !== "paid" && !decided) return verdict
  try {
    return await withCartLock(container, attempt.cartId, () =>
      settle(container, payment, attempt, source),
    )
  } catch (error) {
    if (error instanceof LockBusy) throw new TryLater("Somebody else is working on this order")
    throw error
  }
}

/** Money that fits no order. A person decides; nothing is sent back by itself. */
async function noteOdd(
  container: MedusaContainer,
  payment: RazorpayPayment,
  attempt: Attempt | undefined,
  source: Source,
): Promise<void> {
  const outcome = attempt ? "mismatch" : "unknown"
  await inTransaction(container, async (sql) => {
    const about = { attemptId: attempt?.id ?? null, holdId: attempt?.holdId ?? null, orderId: null }
    if (!(await savePayment(sql, payment, { ...about, outcome, source }))) return
    await noteException(sql, {
      type: attempt ? "payment_mismatch" : "unknown_payment",
      reference: payment.id,
      cartId: attempt?.cartId ?? null,
      amountPaise: payment.amount,
    })
  })
  await warnAboutPayment(container, payment.id, outcome)
}

/** With the lock of the cart */
async function settle(
  container: MedusaContainer,
  payment: RazorpayPayment,
  attempt: Attempt,
  source: Source,
): Promise<ConfirmResult> {
  const sql = sqlFrom(container)
  const saved =
    (await paymentById(sql, payment.id)) ?? (await decide(container, payment, attempt, source))
  switch (saved.outcome) {
    case "accepted":
      return finishHold(container, saved.holdId as string)
    case "duplicate":
    case "sold_out":
    case "too_late":
      await announceRefund(container, payment.id)
  }
  return saved.outcome
}

/** C2: what this payment is, saved in the same step as its consequences. */
async function decide(
  container: MedusaContainer,
  payment: RazorpayPayment,
  attempt: Attempt,
  source: Source,
): Promise<GatewayPayment> {
  const sql = sqlFrom(container)
  const hold = await holdById(sql, attempt.holdId)
  if (!hold) throw new Error(`Attempt ${attempt.id} has no hold`)
  const taken = await orderBefore(sql, attempt)
  if (!taken && (await startedTooLate(container, hold, payment))) {
    await sendBack(container, hold, payment, attempt, source)
  } else if (hold.status === "closed" && !taken) {
    await reviveHold(container, hold, payment, attempt, source)
  } else {
    await inTransaction(container, async (tx) => {
      // The minute job doesn't take the lock of the cart: from here on it waits for us
      await tx("select id from checkout_hold where id = ? for update", [hold.id])
      const other = await orderBefore(tx, attempt)
      const about = { attemptId: attempt.id, holdId: hold.id, orderId: other ?? hold.orderId }
      if (other) {
        await savePayment(tx, payment, { ...about, outcome: "duplicate", source })
        const paid = { orderId: other, amountPaise: payment.amount }
        await noteException(tx, {
          type: "duplicate_payment",
          reference: payment.id,
          cartId: attempt.cartId,
          ...paid,
        })
        await requestRefund(tx, { reason: "duplicate_payment", paymentId: payment.id, ...paid })
        return
      }
      // It was closed in between: the next try finds that out
      const now = await holdById(tx, hold.id)
      if (now?.status === "closed") throw new TryLater("The order was just closed")
      await savePayment(tx, payment, { ...about, outcome: "accepted", source })
      await acceptAttempt(tx, attempt, hold.id)
      await noteOrderToPay(tx, {
        ...hold,
        holdId: hold.id,
        attemptId: attempt.id,
        method: "online",
      })
    })
  }
  const saved = await paymentById(sql, payment.id)
  if (!saved) throw new Error(`Payment ${payment.id} wasn't saved`)
  return saved
}

/**
 * The owner's decision 9: an unpaid order closes 60 minutes after Pay (a setting), and a payment that is started after that makes no order. The
 * customer may have kept Razorpay's window open for days, and the price may be another one by now. What counts is when the payment was
 * started, as Razorpay says: one that was on time and that we only hear of later still makes the order. We go by the clock and not by the
 * status, because the job that closes orders may be late, and a changed cart closes them early.
 */
async function startedTooLate(
  container: MedusaContainer,
  hold: Hold,
  payment: RazorpayPayment,
): Promise<boolean> {
  const { reservation_minutes, unpaid_order_close_minutes } = await getSetting(container, "payment")
  const closes =
    hold.expiresAt.getTime() + (unpaid_order_close_minutes - reservation_minutes) * 60_000
  return payment.created_at * 1000 > closes
}

/** Started too late: no order. The refund is asked for in the same step, so it can't be forgotten. */
async function sendBack(
  container: MedusaContainer,
  hold: Hold,
  payment: RazorpayPayment,
  attempt: Attempt,
  source: Source,
): Promise<void> {
  await inTransaction(container, async (tx) => {
    const about = { attemptId: attempt.id, holdId: hold.id, orderId: hold.orderId }
    await savePayment(tx, payment, { ...about, outcome: "too_late", source })
    const paid = { orderId: hold.orderId, amountPaise: payment.amount }
    await noteException(tx, {
      type: "paid_too_late",
      reference: payment.id,
      cartId: attempt.cartId,
      ...paid,
    })
    await requestRefund(tx, { reason: "paid_too_late", paymentId: payment.id, ...paid })
    // Usually it is closed already
    await closeHold(tx, hold.id, { actor: SYSTEM, reason: "The payment was started too late" })
  })
  await giveBack(container, hold.id)
}

/**
 * The order that this cart has already, or is getting: another payment, or cash. Also when another payment for the same pieces came too late
 * and is on its way back. One cart, one order.
 */
async function orderBefore(sql: Sql, { cartId, holdId }: Attempt): Promise<string | undefined> {
  const [order] = await sql<{ id: string }>(
    `select order_id as id from checkout_hold where cart_id = ? and status in ('confirming', 'converted')
     union all select p.order_id from gateway_payment p join checkout_hold h on h.id = p.hold_id
       where p.outcome = 'accepted' and h.cart_id = ?
     union all select p.order_id from gateway_payment p join checkout_attempt a on a.id = p.attempt_id
       where p.outcome = 'sold_out' and a.hold_id = ?
     limit 1`,
    [cartId, cartId, holdId],
  )
  return order?.id
}

/** This attempt counts, whichever was the open one (T30: also one that a second tab has replaced) */
async function acceptAttempt(sql: Sql, attempt: Attempt, holdId: string): Promise<void> {
  await sql(
    `update checkout_attempt set status = 'superseded', superseded_at = now(), updated_at = now()
     where hold_id = ? and status = 'open' and id <> ?`,
    [holdId, attempt.id],
  )
  await sql("update checkout_attempt set status = 'accepted', updated_at = now() where id = ?", [
    attempt.id,
  ])
}

/**
 * The order was closed, and then its money arrived after all (ADR 0024, 3.4). "Closed" is final, so the same pieces get a new hold with a new
 * order. Money that has arrived goes before a newer hold that isn't paid: that one closes, and its pieces change over inside one lock.
 */
async function reviveHold(
  container: MedusaContainer,
  old: Hold,
  payment: RazorpayPayment,
  attempt: Attempt,
  source: Source,
): Promise<void> {
  const sql = sqlFrom(container)
  const lines = await linesOfHold(sql, old.id)
  const newer = await holdOfCart(sql, old.cartId)
  const newerLines = newer ? await linesOfHold(sql, newer.id) : []
  await withStockLocks(
    container,
    [...lines, ...newerLines].map(({ itemId }) => itemId),
    async () => {
      const made = await inTransaction(container, async (tx) => {
        const why = { actor: { type: "system" }, reason: "An earlier payment has arrived" } as const
        if (newer && !(await closeHold(tx, newer.id, why))) {
          throw new TryLater("The cart has just changed")
        }
        const [person] = await tx<{
          customerId: string | null
          phoneHash: string | null
          networkHash: string | null
        }>(
          `select customer_id as "customerId", phone_hash as "phoneHash", network_hash as "networkHash" from checkout_hold where id = ?`,
          [old.id],
        )
        if (!person) throw new Error(`Hold ${old.id} doesn't exist`)
        const { hold, lines: own } = await newHold(
          tx,
          old.cartId,
          person,
          new Date(),
          lines,
          old.id,
        )
        const about = { attemptId: attempt.id, holdId: hold.id, orderId: hold.orderId }
        await noteOrderToPay(tx, { ...about, cartId: old.cartId, method: "online" })
        await savePayment(tx, payment, { ...about, outcome: "accepted", source })
        await acceptAttempt(tx, attempt, hold.id)
        return { hold, own }
      })
      if (newer) await giveBackLocked(container, sql, newer.id, newerLines)
      // `sold_out` isn't lost: finishHold tries again and then asks for the refund
      await keepHoldLocked(container, sql, made.hold.id, made.own)
    },
  )
}
