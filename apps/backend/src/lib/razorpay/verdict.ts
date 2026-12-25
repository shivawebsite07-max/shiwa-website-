/** What a payment at Razorpay means for us (ADR 0024, 3.2). Every way that a payment reaches us uses this. */
import type { Paise } from "../money"
import type { RazorpayPayment } from "./client"

export type Expected = { gatewayOrderId: string; amountPaise: Paise }

/**
 * - `paid`: captured, for our order and exactly our amount. Only this may become an order
 * - `not_yet`: created or authorized. Razorpay captures by itself; ask again later
 * - `failed`: this try failed. Razorpay can still turn it into `authorized` for 3 days
 * - `refunded`: the money went back
 * - `mismatch`: captured, but for another order, amount or currency, or a part has gone back already. A person decides
 */
export type Verdict = "paid" | "not_yet" | "failed" | "refunded" | "mismatch"

export function judgePayment(payment: RazorpayPayment, expected: Expected): Verdict {
  switch (payment.status) {
    case "created":
    case "authorized":
      return "not_yet"
    case "failed":
      return "failed"
    case "refunded":
      return "refunded"
    case "captured":
      return payment.order_id === expected.gatewayOrderId &&
        payment.amount === expected.amountPaise &&
        payment.currency === "INR" &&
        !payment.amount_refunded
        ? "paid"
        : "mismatch"
  }
}

const FIRST: Verdict[] = ["paid", "mismatch", "refunded", "not_yet", "failed"]

/** The payment that decides about an order with several tries. An order has never more than one that succeeds. */
export function decidingPayment(
  payments: readonly RazorpayPayment[],
  expected: Expected,
): { payment: RazorpayPayment; verdict: Verdict } | undefined {
  return payments
    .map((payment) => ({ payment, verdict: judgePayment(payment, expected) }))
    .sort(
      (a, b) =>
        FIRST.indexOf(a.verdict) - FIRST.indexOf(b.verdict) ||
        b.payment.created_at - a.payment.created_at,
    )[0]
}
