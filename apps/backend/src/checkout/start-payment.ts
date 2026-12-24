/**
 * The customer taps Pay (Task 6.4; CO-06, CO-10, CO-15, CT-05, T07; ADR 0024, 2.1, steps S1 to S7; ADR 0027): check everything, set the
 * pieces aside (all or none), and only then ask Razorpay for an order.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { toMedusaAmount, type Paise } from "../lib/money"
import { razorpayConfig } from "../lib/razorpay"
import { scrubText } from "../lib/scrub"
import { holdCouponUntil, releaseCoupon } from "../offers/cart-coupon"
import { SYSTEM } from "../orders/moves"
import { noteOrderToPay } from "../orders/order-ops"
import { getSetting } from "../settings"
import {
  attemptById,
  AttemptError,
  openAttempt,
  RAZORPAY,
  saveSession,
  type Attempt,
} from "./attempts"
import {
  checkedTotals,
  holdCouponOrRefuse,
  refuseWhileSwitchedOff,
  soldOut,
  type PayBy,
} from "./before-payment"
import {
  checkOpenHolds,
  closeHold,
  giveBackLocked,
  HOLD,
  holdOfCart,
  linesOfHold,
  newHold,
  samePieces,
  type Hold,
  type HoldLine,
  type Person,
} from "./holds"
import { cartDetails } from "./cart-details"
import { finishHold } from "./finish-order"
import { Refusal, tryAgain } from "./refusal"
import { networkHash, noteOrderSignals, phoneHash } from "./signals"
import { takeSnapshot } from "./snapshot"
import {
  LockBusy,
  lookAtStock,
  NotEnoughStock,
  reserveLines,
  withCartLock,
  withStockLocks,
  type StockLook,
} from "./stock"
import type { CheckoutTotals } from "./totals"

/** Medusa's name for our provider: <identifier>_<id in medusa-config.ts> */
export const RAZORPAY_PROVIDER = "pp_razorpay_india"

export type StartedPayment = {
  hold: Hold
  attempt: Attempt
  /** What the shop needs to open Razorpay's window. Null for cash */
  razorpay: {
    key_id: string
    order_id: string
    amount_paise: Paise
    currency: "INR"
    /** Seconds until the pieces are given back: the window's `timeout` */
    timeout_seconds: number
    /** Ways to pay that the window must not show (AD-22) */
    hidden_methods: string[]
  } | null
}

const CART_CHANGED = { actor: { type: "customer" }, reason: "The cart was changed" } as const

type Wish = { method: PayBy; seen: string; ip: string; now?: Date }

/** Null for an unknown cart. Throws a `Refusal` when the customer can't pay now, and says why. */
export async function startPayment(
  container: MedusaContainer,
  cartId: string,
  { method, seen, ip, now = new Date() }: Wish,
): Promise<StartedPayment | null> {
  try {
    await refuseWhileSwitchedOff(container, method)
    return await withCartLock(container, cartId, async () => {
      const sql = sqlFrom(container)
      const before = await holdOfCart(sql, cartId)
      if (before?.status === "confirming") {
        await finishHold(container, before.id).catch((error: unknown) => {
          // The minute job goes on trying. The customer mustn't pay again
          container
            .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
            .error(`Hold ${before.id} could not be finished: ${scrubText(String(error))}`)
        })
        refuseSecondOrder(await holdOfCart(sql, cartId))
      } else refuseSecondOrder(before)
      let started
      try {
        await holdCouponOrRefuse(container, cartId, method)
        const totals = await checkedTotals(container, cartId, { method, seen, ip })
        if (!totals) return null
        started = await setAside(container, sql, cartId, totals, { method, seen, ip, now })
      } catch (error) {
        // Nothing is held for this cart, so the coupon isn't either
        await releaseCoupon(sql, cartId)
        throw error
      }
      await holdCouponUntil(sql, cartId, started.hold.expiresAt)
      await noteOrderSignals(sql, cartId, ip)
      if (method === "cod") return { ...started, razorpay: null }
      return await withRazorpay(container, started, now)
    })
  } catch (error) {
    if (error instanceof LockBusy) throw tryAgain()
    if (error instanceof AttemptError && error.reason === "already_paid") throw alreadyPaid()
    throw error
  }
}

const alreadyPaid = (): Refusal =>
  new Refusal(409, {
    type: "already_paid",
    message:
      "We have received a payment for this order and are confirming it. Please don't pay again.",
  })

/** One cart, one order. The browser asks for the payment status and then shows that order. */
function refuseSecondOrder(hold: Hold | undefined): void {
  if (hold?.status === "confirming" || hold?.status === "converted") throw alreadyPaid()
}

const personOf = ({ buyer }: CheckoutTotals, ip: string): Person => {
  const phone = buyer?.shipping_address?.phone
  return {
    customerId: buyer?.customer_id ?? null,
    phoneHash: phone ? phoneHash(phone) : null,
    networkHash: networkHash(ip),
  }
}

/** Steps S4 and S5: the hold with its attempt, and the reservations. */
async function setAside(
  container: MedusaContainer,
  sql: Sql,
  cartId: string,
  totals: CheckoutTotals,
  { method, seen, ip, now }: Required<Wish>,
): Promise<{ hold: Hold; attempt: Attempt }> {
  const pieces = totals.lines.map(({ variant_id, quantity }) => ({
    variantId: variant_id ?? "",
    quantity,
  }))
  const wanted = new Map<string, number>()
  for (const { variantId, quantity } of pieces) {
    wanted.set(variantId, (wanted.get(variantId) ?? 0) + quantity)
  }
  const refuseShort = ({ short }: StockLook) => {
    if (short.size > 0) throw soldOut(shortLines(totals, short), totals, seen)
  }
  const { reservation_minutes } = await getSetting(container, "payment")
  const until = new Date(now.getTime() + reservation_minutes * 60_000)

  const details = await cartDetails(sql, cartId)
  const before = await holdOfCart(sql, cartId)
  const heldBefore = before ? await linesOfHold(sql, before.id) : []
  const items = await sql<{ id: string | null }>(
    "select inventory_item_id as id from catalogue_variant where variant_id = any(?)",
    [[...wanted.keys()]],
  )
  try {
    return await withStockLocks(
      container,
      [...items.map(({ id }) => id), ...heldBefore.map(({ itemId }) => itemId)],
      async () => {
        const old = await holdOfCart(sql, cartId)
        refuseSecondOrder(old)
        // The 15 minutes count from the first tap. After the end, everything starts anew
        const running = old?.status === "active" && old.expiresAt > now
        const goesOn = running && samePieces(heldBefore, pieces)
        const look = goesOn ? null : await lookAtStock(sql, cartId, wanted)
        if (look) refuseShort(look)
        const reuse = old && (goesOn || (look && samePieces(heldBefore, pieces, look.places)))

        const made = await inTransaction(container, async (tx) => {
          const person = personOf(totals, ip)
          if (!goesOn) await checkOpenHolds(tx, cartId, person)
          let current: { hold: Hold; lines: HoldLine[] }
          if (old && reuse) {
            current = { hold: old, lines: heldBefore }
            if (!goesOn) current.hold = await reopen(tx, old, person, until)
          } else {
            if (old && !(await closeHold(tx, old.id, CART_CHANGED))) throw tryAgain()
            const places = pieces.map((piece) => {
              const place = look?.places.get(piece.variantId)
              if (!place) throw new Error(`No place for variant ${piece.variantId}`)
              return { ...piece, ...place }
            })
            current = await newHold(tx, cartId, person, until, places)
          }
          const attempt = await openAttempt(tx, {
            holdId: current.hold.id,
            cartId,
            method,
            amountPaise: totals.grand_total_paise,
            version: totals.version,
            ...takeSnapshot(totals, current.lines, details),
          })
          await noteOrderToPay(tx, {
            orderId: current.hold.orderId,
            cartId,
            holdId: current.hold.id,
            attemptId: attempt.id,
            method,
          })
          return { ...current, attempt }
        })
        if (goesOn) return made

        // A changed cart: the old pieces go back and the new ones come inside one lock, so nobody else gets them in between
        if (old && !reuse) await giveBackLocked(container, sql, old.id, heldBefore)
        try {
          await reserveLines(container, sql, made.lines)
        } catch (error) {
          if (!(error instanceof NotEnoughStock)) throw error
          await inTransaction(container, (tx) =>
            closeHold(tx, made.hold.id, { actor: SYSTEM, reason: "Sold out" }),
          )
          await giveBackLocked(container, sql, made.hold.id, made.lines)
          const { short } = await lookAtStock(sql, cartId, wanted)
          throw soldOut(shortLines(totals, short), totals, seen)
        }
        const [hold] = await sql<Hold>(
          `update checkout_hold set status = 'active', updated_at = now() where id = ? and status in ('opening', 'active')
           returning ${HOLD}`,
          [made.hold.id],
        )
        if (!hold) throw tryAgain()
        return { hold, attempt: made.attempt }
      },
    )
  } catch (error) {
    if (!(error instanceof LockBusy)) throw error
    // Many want this piece. If it is gone by now, say so instead of letting them try again and again
    refuseShort(await lookAtStock(sql, cartId, wanted))
    throw error
  }
}

/** The same hold for a new try after its end (ADR 0024, 2.1) */
async function reopen(sql: Sql, old: Hold, person: Person, until: Date): Promise<Hold> {
  const [hold] = await sql<Hold>(
    `update checkout_hold set status = case when status = 'expired' then 'opening' else status end, expires_at = ?, released_at = null,
       check_at = null, customer_id = ?, phone_hash = ?, network_hash = ?, updated_at = now()
     where id = ? and status in ('opening', 'active', 'expired')
     returning ${HOLD}`,
    [until, person.customerId, person.phoneHash, person.networkHash, old.id],
  )
  if (!hold) throw tryAgain()
  return hold
}

function shortLines(totals: CheckoutTotals, short: ReadonlyMap<string, number>) {
  // The guard refused, although we had just seen enough: then nobody can say which piece
  const none = short.size === 0
  return totals.lines.flatMap(({ id, title, variant_id }) => {
    const left = none ? 0 : short.get(variant_id ?? "")
    if (left === undefined) return []
    return [
      left > 0
        ? {
            line_id: id,
            reason: "less_stock" as const,
            text: `Only ${left} of ${title} can be ordered now. Please change the quantity.`,
          }
        : {
            line_id: id,
            reason: "sold_out" as const,
            text: `${title} has just sold out. Please remove it from your cart.`,
          },
    ]
  })
}

/** Steps S6 and S7. The pieces are held already, but no lock on them: Razorpay may take seconds. */
async function withRazorpay(
  container: MedusaContainer,
  { hold, attempt: opened }: { hold: Hold; attempt: Attempt },
  now: Date,
): Promise<StartedPayment> {
  const sql = sqlFrom(container)
  const attempt = await withSession(container, sql, opened)
  const config = razorpayConfig(process.env)
  if (!config || !attempt.gatewayOrderId) throw cantStart()
  const { payment_methods_hidden } = await getSetting(container, "switches")
  return {
    hold,
    attempt,
    razorpay: {
      key_id: config.keyId,
      order_id: attempt.gatewayOrderId,
      amount_paise: attempt.amountPaise,
      currency: "INR",
      timeout_seconds: Math.max(1, Math.floor((hold.expiresAt.getTime() - now.getTime()) / 1000)),
      hidden_methods: payment_methods_hidden,
    },
  }
}

const cantStart = (): Refusal =>
  new Refusal(503, {
    type: "payment_unavailable",
    message: "The payment could not be started. Nothing was charged. Please try again in a minute.",
  })

/**
 * Medusa's record of the payment, with our amount. Not linked to the cart: Medusa would change or delete it together with the cart. The
 * provider makes the Razorpay order.
 */
export async function withSession(
  container: MedusaContainer,
  sql: Sql,
  attempt: Attempt,
): Promise<Attempt> {
  if (attempt.sessionId && attempt.gatewayOrderId) return attempt
  const payments = container.resolve(Modules.PAYMENT)
  const amount = toMedusaAmount(attempt.amountPaise)
  const collection = await payments.createPaymentCollections({ currency_code: "inr", amount })
  try {
    const session = await payments.createPaymentSession(collection.id, {
      provider_id: RAZORPAY_PROVIDER,
      currency_code: "inr",
      amount,
      data: { attempt_id: attempt.id },
    })
    await saveSession(sql, attempt.id, session.id)
  } catch (error) {
    await payments.deletePaymentCollections([collection.id])
    container
      .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
      .error(`${RAZORPAY}: no order for attempt ${attempt.id}: ${scrubText(String(error))}`)
    throw cantStart()
  }
  return (await attemptById(sql, attempt.id)) ?? attempt
}
