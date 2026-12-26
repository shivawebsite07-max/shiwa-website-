/**
 * Ends holds that nobody paid for (Task 6.4; CO-10, T12; ADR 0024, 2.6; ADR 0027). Runs every minute. Two runs at once are harmless: each
 * hold has one worker, and every step looks again whether it is still needed.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { decidingPayment, razorpayFrom } from "../lib/razorpay"
import { assertPaise } from "../lib/money"
import { SYSTEM } from "../orders/moves"
import { getSetting } from "../settings"
import { confirmOrderFromPayment, TryLater } from "./confirm-payment"
import { RETURNED } from "./gateway-payments"
import { closeHold, giveBack, holdById, HOLD, type Hold } from "./holds"
import { LockBusy } from "./stock"

/** So long Razorpay may take to say what became of a payment that is under way */
export const WAIT_FOR_BANK_MS = 5 * 60_000
/** For the question whether somebody paid. No answer: the hold ends; a payment that comes later is dealt with then */
const ASK_MS = 3_000
/** Most holds have one or two attempts. Somebody who keeps changing address or coupon can have many */
const ASK_AT_ONCE = 5
/** Something is wrong if a hold is still here so long after its end */
const STUCK_MS = 15 * 60_000

/** Holds to look at. Taking one keeps other workers away from it for a minute. */
async function claimHold(sql: Sql, now: Date): Promise<Hold | undefined> {
  const [hold] = await sql<Hold>(
    `update checkout_hold set check_at = ?::timestamptz + interval '1 minute' where id = (
       select id from checkout_hold where (check_at is null or check_at <= ?) and (
         (status = 'active' and expires_at <= ?)
         -- The process stopped between writing the hold and reserving its pieces
         or (status = 'opening' and updated_at <= ?::timestamptz - interval '1 minute')
         or (status in ('expired', 'closed') and released_at is null and updated_at <= ?::timestamptz - interval '10 seconds'))
         -- Paid: it becomes an order (unfinished.ts)
         and not exists (select 1 from gateway_payment p where p.hold_id = checkout_hold.id and p.outcome = 'accepted')
       order by expires_at limit 1 for update skip locked)
     returning ${HOLD}`,
    [now, now, now, now, now],
  )
  return hold
}

type Money = { state: "none" } | { state: "coming" } | { state: "paid"; paymentId: string }

/** Has anybody paid for this hold? Also asked for replaced attempts: their window can still be open in another tab. */
async function moneyFor(sql: Sql, holdId: string): Promise<Money> {
  const client = razorpayFrom(process.env)
  const attempts = await sql<{ order: string; amount: string }>(
    `select gateway_order_id as "order", amount_paise::text as amount from checkout_attempt
     where hold_id = ? and gateway_order_id is not null order by created_at desc`,
    [holdId],
  )
  if (!client) return { state: "none" }
  // Decided before: that money goes back, while the customer may be paying in a newer window
  const returned = await sql<{ id: string }>(
    `select payment_id as id from gateway_payment where gateway_order_id = any(?) and outcome in ${RETURNED}`,
    [attempts.map(({ order }) => order)],
  )
  let coming = false
  for (let at = 0; at < attempts.length; at += ASK_AT_ONCE) {
    let answers = 0
    const found = await Promise.all(
      attempts.slice(at, at + ASK_AT_ONCE).map(async ({ order, amount }) => {
        try {
          const expected = { gatewayOrderId: order, amountPaise: assertPaise(Number(amount)) }
          const payments = await client.paymentsOf(order, ASK_MS)
          answers += 1
          return decidingPayment(
            payments.filter((one) => !returned.some(({ id }) => id === one.id)),
            expected,
          )
        } catch {
          return undefined
        }
      }),
    )
    const paid = found.find((one) => one?.verdict === "paid")
    if (paid) return { state: "paid", paymentId: paid.payment.id }
    // "created": the customer was sent to the bank, which happens to everybody who then gives up
    coming ||= found.some((one) => one?.payment.status === "authorized")
    // Razorpay can't be reached: asking for the older ones as well would only take time
    if (answers === 0) break
  }
  return { state: coming ? "coming" : "none" }
}

/**
 * While we asked Razorpay, a second try by the customer may have made the hold longer, or its payment may have arrived. First the lock on the
 * row, then the look at the payments: `decide` in confirm-payment.ts locks the same row, and one statement alone wouldn't see what it saved.
 */
const expire = (container: MedusaContainer, hold: Hold, now: Date): Promise<boolean> =>
  inTransaction(container, async (sql) => {
    await sql("select id from checkout_hold where id = ? for update", [hold.id])
    const ended = await sql(
      `update checkout_hold set status = 'expired', updated_at = now()
       where id = ? and status = ? and (status = 'opening' or expires_at <= ?)
         and not exists (select 1 from gateway_payment p where p.hold_id = checkout_hold.id and p.outcome = 'accepted') returning id`,
      [hold.id, hold.status, now],
    )
    return ended.length > 0
  })

/**
 * `close`: for good, with its unpaid order, and why. Otherwise the customer can still come back to it.
 * `paid`: the hold stays, and the payment is being turned into an order.
 */
export type HoldEnd = "ended" | "paid" | "waits" | "changed"

export async function endHold(
  container: MedusaContainer,
  hold: Hold,
  { now = new Date(), close = null }: { now?: Date; close?: string | null } = {},
): Promise<HoldEnd> {
  const sql = sqlFrom(container)
  if (close !== null || hold.status === "active" || hold.status === "opening") {
    const money = await moneyFor(sql, hold.id)
    if (money.state === "paid") {
      await confirmOrderFromPayment(container, money.paymentId, "timer").catch((error: unknown) => {
        // It will be tried again: by the next run, or because the webhook is
        if (!(error instanceof TryLater)) throw error
      })
      return "paid"
    }
    if (money.state === "coming" && now.getTime() < hold.expiresAt.getTime() + WAIT_FOR_BANK_MS) {
      return "waits"
    }
  }
  if (close !== null) {
    const why = { actor: SYSTEM, reason: close }
    if (!(await inTransaction(container, (tx) => closeHold(tx, hold.id, why)))) return "changed"
  } else if (hold.status === "active" || hold.status === "opening") {
    if (!(await expire(container, hold, now))) return "changed"
  }
  await giveBack(container, hold.id)
  return "ended"
}

/** Returns how many holds ended. `stopAt`: the job has other work to do as well. */
export async function expireHolds(
  container: MedusaContainer,
  { now = new Date(), stopAt = Date.now() + 30_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  let ended = 0
  while (Date.now() < stopAt) {
    const hold = await claimHold(sql, now)
    if (!hold) break
    let end: HoldEnd | "failed" = "failed"
    try {
      end = await endHold(container, hold, { now })
      if (end === "ended") ended += 1
      logger.info(`Hold ${hold.id} (${hold.status}): ${end}`)
    } catch (error) {
      // One that fails doesn't hold up the others. It comes back in a minute
      const text = errorNote(error)
      logger.error(`Hold ${hold.id} could not be ended: ${text}`)
    }
    if (
      (end === "failed" || end === "paid") &&
      now.getTime() > hold.expiresAt.getTime() + STUCK_MS
    ) {
      await alertOwner(logger, {
        severity: "critical",
        key: `hold:stuck:${hold.id}`,
        title:
          end === "paid"
            ? "A customer has paid, but the order isn't confirmed yet"
            : "Pieces of an unpaid order can't be given back",
        details: `Hold ${hold.id}. The shop tries again every minute.`,
      })
    }
  }
  return ended
}

/**
 * An order that nobody has paid closes after 60 minutes (T12, second half; a setting), counted from Pay like the 15 minutes. Its pieces
 * have been free since then. Money that still comes is dealt with by `confirmOrderFromPayment`. Returns how many closed.
 */
export async function closeUnpaidOrders(
  container: MedusaContainer,
  { now = new Date(), stopAt = Date.now() + 10_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const { reservation_minutes, unpaid_order_close_minutes } = await getSetting(container, "payment")
  const more = unpaid_order_close_minutes - reservation_minutes
  let closed = 0
  while (Date.now() < stopAt) {
    const [hold] = await sql<Hold>(
      `update checkout_hold set check_at = ?::timestamptz + interval '1 minute' where id = (
         select h.id from checkout_hold h where h.status = 'expired' and h.released_at is not null
           and h.expires_at <= ?::timestamptz - make_interval(mins => ?) and (h.check_at is null or h.check_at <= ?)
           and not exists (select 1 from gateway_payment p where p.hold_id = h.id and p.outcome = 'accepted')
         order by h.expires_at limit 1 for update skip locked)
       returning ${HOLD}`,
      [now, now, more, now],
    )
    if (!hold) break
    try {
      const close = `Not paid within ${unpaid_order_close_minutes} minutes`
      if ((await endHold(container, hold, { now, close })) === "ended") closed += 1
    } catch (error) {
      logger.error(`Hold ${hold.id} could not be closed: ${errorNote(error)}`)
    }
  }
  return closed
}

/**
 * Before a customer's data is deleted: ends their unpaid holds, for good. Throws while a payment of theirs is on its way to becoming an
 * order; the deletion is then tried again later.
 */
export async function endHoldsOf(
  container: MedusaContainer,
  customerIds: string[],
  phoneHashes: string[],
): Promise<void> {
  const sql = sqlFrom(container)
  const holds = await sql<Hold>(
    `select ${HOLD} from checkout_hold where (customer_id = any(?) or phone_hash = any(?))
       and status in ('opening', 'active', 'confirming', 'expired')`,
    [customerIds, phoneHashes],
  )
  for (const hold of holds) {
    const end =
      hold.status === "confirming"
        ? "paid"
        : await endHold(container, hold, { close: "The customer's data was deleted" })
    if (end !== "ended" && (await holdById(sql, hold.id))?.status !== "closed") {
      throw new Error("A payment of this customer is still under way")
    }
  }
}
