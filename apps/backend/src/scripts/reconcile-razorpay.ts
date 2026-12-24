/**
 * Compares the payments at Razorpay with our orders, now instead of in 15 minutes (Task 6.7; docs/runbooks/04-money-taken-no-order.md).
 * Run (with `pnpm dev:up` running):   pnpm razorpay:reconcile              the last 24 hours
 *                                     pnpm razorpay:reconcile 72           the last 72 hours, at most 168
 *                                     pnpm razorpay:reconcile pay_Abc123   only this payment
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { checkPayment } from "../reconciliation/one-payment"
import { reconcilePayments } from "../reconciliation/payments"

export default async function reconcileRazorpay({ container, args }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const what = args?.[0] ?? "24"
  if (/^pay_[A-Za-z0-9]{6,40}$/.test(what)) {
    const { result, order, explanation } = await checkPayment(container, what)
    logger.info(
      `Payment ${what}: ${result}. ${explanation}${order ? ` Order number: ${order}.` : ""}`,
    )
    return
  }
  const hours = Number(what)
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Give a number of hours from 1 to 168, or a payment id that starts with pay_",
    )
  }
  const found = await reconcilePayments(container, { hours })
  if (!found) {
    logger.error("The check is running already, or it failed. The lines above say why.")
    return
  }
  logger.info(
    `${found.checked} payments in ${hours} hours. Orders that were missing and are there now: ${found.fixed}. For a person to look at: ${found.mismatches}.`,
  )
  if (found.details) logger.info(JSON.stringify(found.details))
}
