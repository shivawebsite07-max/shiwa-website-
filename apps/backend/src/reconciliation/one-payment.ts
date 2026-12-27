/** One payment, looked at by a person (Task 6.7; runbook 4). For the admin and for `pnpm razorpay:reconcile`. */
import type { MedusaContainer } from "@medusajs/framework/types"

import { confirmOrderFromPayment, TryLater, type ConfirmResult } from "../checkout/confirm-payment"
import { sqlFrom } from "../lib/db"
import { RazorpayError } from "../lib/razorpay"
import { orderNumber } from "../orders/find-for-tracking"

export type PaymentCheck = {
  payment_id: string
  result: string
  /** "SJ10482" */
  order: string | null
  explanation: string
}

const MEANING: Record<ConfirmResult | "later", string> = {
  confirmed: "The payment has its order.",
  duplicate:
    "This customer paid twice for the same order. There is one order, and a request to send this payment back.",
  sold_out:
    "The payment came too late and the piece is sold. There is no order, and a request to send the money back.",
  too_late:
    "The payment was started after its order had closed. There is no order, and a request to send the money back.",
  coupon_used:
    "The payment came after its 15 minutes, and its coupon was used up in another order by then. There is no order, and a request to send the money back.",
  credit_used:
    "The payment came after its 15 minutes, and its store credit was used up in another order by then. There is no order, and a request to send the money back.",
  mismatch:
    "The amount or currency isn't what the shop asked for, or a part was sent back already. A person must decide.",
  unknown: "The shop doesn't know this payment. It may be from a payment link or another shop.",
  failed: "The payment failed. No money was taken.",
  not_yet:
    "The bank hasn't confirmed the payment yet. Look again in a few minutes. After 45 minutes Razorpay sends the money back by itself.",
  refunded: "The money was sent back already.",
  later: "It can't be decided right now. Please try again in a minute.",
}

export async function checkPayment(
  container: MedusaContainer,
  paymentId: string,
): Promise<PaymentCheck> {
  let result: ConfirmResult | "later"
  try {
    result = await confirmOrderFromPayment(container, paymentId, "reconciliation")
  } catch (error) {
    if (error instanceof RazorpayError && error.kind === "refused") {
      return {
        payment_id: paymentId,
        result: "not_found",
        order: null,
        explanation:
          "Razorpay doesn't know this payment id. Please copy it again from its dashboard.",
      }
    }
    if (!(error instanceof TryLater) && !(error instanceof RazorpayError)) throw error
    result = "later"
  }
  const [order] = await sqlFrom(container)<{ display_id: number }>(
    `select o.display_id from gateway_payment p join "order" o on o.id = p.order_id and not o.is_draft_order where p.payment_id = ?`,
    [paymentId],
  )
  return {
    payment_id: paymentId,
    result,
    order: order ? orderNumber(order.display_id) : null,
    explanation: MEANING[result],
  }
}
