/**
 * The checks before a payment (Tasks 5.1, 5.5, 5.6 and 6.4; CO-15, CO-16, CT-05, AD-22, T13, T33, T35), used by `startPayment`. Each throws a `Refusal` with the answer for the browser.
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { sqlFrom } from "../lib/db"
import { holdCoupon, removeCoupon } from "../offers/cart-coupon"
import { getSetting, onlinePaymentPossible } from "../settings"
import { hasAddress } from "./buyer"
import type { Payment } from "./price-order"
import { Refusal } from "./refusal"
import { wantsCredit } from "./store-credit"
import { acceptPrices, computeCheckoutTotals, showTotals, type CheckoutTotals } from "./totals"

export type PayBy = NonNullable<Payment>

/**
 * The emergency switches, enforced on the server (rule 13, AD-22). Read from the database, never from the cache. Only starting a
 * payment is refused: a payment already made must still become an order.
 */
export async function refuseWhileSwitchedOff(
  container: MedusaContainer,
  method: PayBy,
  cartId: string,
): Promise<void> {
  const switches = await getSetting(container, "switches")
  if (switches.checkout_paused) {
    throw new Refusal(503, { type: "checkout_paused", message: switches.checkout_paused_message })
  }
  // Cash has its own switch, among the COD rules (src/checkout/rules.ts)
  if (method === "online" && !onlinePaymentPossible(switches)) {
    // Store credit may pay for everything, and then nothing goes through Razorpay. The totals look at it
    if (await wantsCredit(sqlFrom(container), cartId)) return
    throw new Refusal(503, {
      type: "online_payment_off",
      message: "Online payment isn't available right now. Please try again later.",
    })
  }
}

/**
 * Holds the coupon for this payment (T35). If it can't be used any more, the customer is told once and sees the new total before
 * trying again; nobody ever pays more than what was shown.
 */
export async function holdCouponOrRefuse(
  container: MedusaContainer,
  cartId: string,
  method: PayBy,
): Promise<void> {
  const problem = await holdCoupon(container, cartId, method)
  if (!problem) return
  const { text, ...rest } = problem
  const keep = problem.code === "phone_needed"
  if (!keep) await removeCoupon(container, cartId)
  throw new Refusal(409, {
    type: "coupon_problem",
    message: keep ? text : `${text} We removed the coupon, so please check the new total.`,
    ...rest,
  })
}

export type StockProblem = { line_id: string; reason: "sold_out" | "less_stock"; text: string }

export const soldOut = (lines: StockProblem[], totals: CheckoutTotals, seen: string): Refusal =>
  new Refusal(409, {
    type: "sold_out",
    message: `${lines[0]?.text ?? "A piece has just sold out."} Nothing was charged.`,
    lines,
    totals: showTotals(totals, seen),
  })

/** `seen`: the version of the total that the customer has in front of them. Null for an unknown cart. */
export async function checkedTotals(
  container: MedusaContainer,
  cartId: string,
  { method, seen, ip }: { method: PayBy; seen: string; ip: string },
): Promise<CheckoutTotals | null> {
  const totals = await computeCheckoutTotals(container, cartId, { paymentMethod: method, ip })
  if (!totals) return null
  const refuse = (type: string, message: string) =>
    new Refusal(409, { type, message, totals: showTotals(totals, seen) })
  const lines = totals.warnings.flatMap(({ code, text, line_id }) =>
    line_id && (code === "sold_out" || code === "less_stock")
      ? [{ line_id, reason: code, text }]
      : [],
  )
  if (lines.length > 0) throw soldOut(lines, totals, seen)
  if (totals.lines.length > 0 && !hasAddress(totals.buyer)) {
    throw refuse("address_needed", "Please enter your delivery address first.")
  }
  // Without the state nobody knows which GST it is, and the order could get no invoice (AD-05; ADR 0040)
  if (totals.lines.length > 0 && totals.gst.supply === null) {
    throw refuse(
      "address_needed",
      "We don't know the state of your delivery address. Please check its pincode and state.",
    )
  }
  if (totals.lines.length > 0 && totals.shipping_is_estimate) {
    throw refuse("delivery_needed", "Please choose how we should deliver first.")
  }
  if (totals.decision.panRequired && !totals.tax_identity) {
    throw new Refusal(400, {
      type: "pan_required",
      message: "Orders above ₹2,00,000 need your PAN. It is required by law.",
    })
  }
  if (!totals.can_pay) {
    const problem = totals.warnings.find(({ blocking }) => blocking)
    throw refuse("cannot_pay", problem?.text ?? "Your cart is empty. Add a piece first.")
  }
  if (seen !== totals.version) {
    throw refuse(
      "total_changed",
      "The total of your order has changed. Please check it before you pay.",
    )
  }
  await acceptPrices(sqlFrom(container), totals)
  return totals
}
