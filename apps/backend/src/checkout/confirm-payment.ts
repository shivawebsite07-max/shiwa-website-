/**
 * The one way from a payment to an order (rule 3; ADR 0024, section 3). Webhook, browser and the 15-minute check only bring a
 * payment id; what counts is what Razorpay answers now. Calling it twice changes nothing the second time.
 *
 * TODO(Task 6.5): make the order (steps C2 to C7), and note every payment in `gateway_payment`. Until then nobody can pay in the shop,
 * and a payment that is right ends as TryLater, so that it is never taken for done.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { alertOwner } from "../lib/owner-alerts"
import { judgePayment, razorpayFrom, type Verdict } from "../lib/razorpay"
import { attemptByGatewayOrder } from "./attempts"

/** Not possible now, perhaps later. The message is saved and shown to staff, so it holds nothing about a customer. */
export class TryLater extends Error {
  override name = "TryLater"
}

/** `unknown`: money for an order that isn't ours */
export type ConfirmResult = Exclude<Verdict, "paid"> | "unknown"

export async function confirmOrderFromPayment(
  container: MedusaContainer,
  paymentId: string,
): Promise<ConfirmResult> {
  const client = razorpayFrom(process.env)
  if (!client) throw new TryLater("Razorpay's keys are not set")
  const payment = await client.payment(paymentId)
  const attempt = payment.order_id
    ? await attemptByGatewayOrder(sqlFrom(container), payment.order_id)
    : undefined
  const verdict = attempt?.gatewayOrderId
    ? judgePayment(payment, {
        gatewayOrderId: attempt.gatewayOrderId,
        amountPaise: attempt.amountPaise,
      })
    : "unknown"
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  if (verdict === "unknown") {
    await alertOwner(logger, {
      severity: "warning",
      key: `payment:unknown:${paymentId}`,
      title: "A payment at Razorpay belongs to no order of the shop",
      details: `Payment ${paymentId}. Nothing was changed. Look it up in Razorpay's dashboard: was it a payment link or a test?`,
    })
  }
  if (verdict === "mismatch") {
    await alertOwner(logger, {
      severity: "critical",
      key: `payment:mismatch:${paymentId}`,
      title: "A payment doesn't fit its order: other amount or currency",
      details: `Payment ${paymentId}. No order was made and no money was sent back. Please decide in Razorpay's dashboard.`,
    })
  }
  if (verdict === "paid") throw new TryLater("Paid, but orders can't be confirmed yet (Task 6.5)")
  return verdict
}
