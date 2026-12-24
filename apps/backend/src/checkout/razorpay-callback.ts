/**
 * What the browser says after a payment (Task 6.2; CO-06, rule 3; ADR 0024, 3.1). It is only a hint: the ids are looked up in our
 * own table, the signature is checked, and then Razorpay itself is asked. Amounts from the browser don't exist here.
 *
 * TODO(Task 6.5): the route POST /store/carts/:id/payment-callback (owner of the cart only), which gives a payment with the verdict
 * "paid" to confirmOrderFromPayment(source: "client_callback") and reports a wrong signature (security-log.ts).
 */
import { z } from "@medusajs/framework/zod"

import type { Sql } from "../lib/db"
import {
  isCallbackSignature,
  judgePayment,
  type RazorpayClient,
  type RazorpayPayment,
  type Verdict,
} from "../lib/razorpay"
import { attemptByGatewayOrder, type Attempt } from "./attempts"

/** The three fields of Razorpay's window, and nothing else */
export const callbackSchema = z.strictObject({
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/),
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]{6,40}$/),
  razorpay_signature: z.string().regex(/^[0-9a-f]{64}$/),
})

export type CallbackAnswer =
  /** No such Razorpay order for this cart: 404, and noted (T34) */
  | { result: "unknown_order" }
  /** Not from Razorpay: refused, and noted. Nothing was asked at Razorpay */
  | { result: "wrong_signature" }
  | { result: "checked"; attempt: Attempt; payment: RazorpayPayment; verdict: Verdict }

export async function checkCallback(
  { sql, client, keySecret }: { sql: Sql; client: RazorpayClient; keySecret: string },
  cartId: string,
  body: z.infer<typeof callbackSchema>,
): Promise<CallbackAnswer> {
  const attempt = await attemptByGatewayOrder(sql, body.razorpay_order_id)
  if (!attempt?.gatewayOrderId || attempt.cartId !== cartId) return { result: "unknown_order" }
  const signed = {
    orderId: attempt.gatewayOrderId,
    paymentId: body.razorpay_payment_id,
    signature: body.razorpay_signature,
  }
  if (!isCallbackSignature(signed, keySecret)) return { result: "wrong_signature" }
  const payment = await client.payment(body.razorpay_payment_id)
  const verdict = judgePayment(payment, {
    gatewayOrderId: attempt.gatewayOrderId,
    amountPaise: attempt.amountPaise,
  })
  return { result: "checked", attempt, payment, verdict }
}
