/**
 * POST /store/carts/:id/payment-callback: the three fields that Razorpay's window gives the browser (Task 6.5; CO-06, rule 3, T09, T34; ADR
 * 0024, 3.1). Only a hint: the signature is checked and Razorpay is asked. The answer is the same as of payment-status. guardOwnership has
 * checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { confirmOrderFromPayment, TryLater } from "../../../../../checkout/confirm-payment"
import { paymentStatus, type PaymentStatus } from "../../../../../checkout/payment-status"
import { callbackSchema, checkCallback } from "../../../../../checkout/razorpay-callback"
import { sqlFrom } from "../../../../../lib/db"
import { RazorpayError, razorpayConfig, razorpayFrom } from "../../../../../lib/razorpay"
import { scrubText } from "../../../../../lib/scrub"
import { reportBlocked } from "../../../../../lib/security-log"
import { clientIp, notFound, parse } from "../../../../_lib"

const ROUTE = "POST /store/carts/:id/payment-callback"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const body = parse(callbackSchema, req.body)
  const cartId = String(req.params.id)
  const sql = sqlFrom(req.scope)
  const client = razorpayFrom(process.env)
  const config = razorpayConfig(process.env)
  const answer = async (checking = false) => {
    const now = await paymentStatus(sql, cartId)
    // There is a payment, so "try again" would be wrong as long as we don't know more
    const waits = checking && ["none", "open", "expired"].includes(now.state)
    res.json({ payment: waits ? ({ state: "checking" } satisfies PaymentStatus) : now })
  }
  if (!client || !config) return answer(true)

  let checking = false
  try {
    const checked = await checkCallback({ sql, client, keySecret: config.keySecret }, cartId, body)
    if (checked.result !== "checked") {
      const wrong = checked.result === "wrong_signature"
      reportBlocked(req, {
        route: ROUTE,
        kind: wrong ? "payment_signature" : "gateway_order",
        answer: wrong ? "foreign" : "unknown",
        customerId: null,
        ip: clientIp(req),
        suspicious: true,
      })
      if (!wrong) throw notFound("Payment")
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This payment could not be verified. If money was taken, we will find it and confirm your order.",
      )
    }
    if (checked.verdict === "paid") {
      await confirmOrderFromPayment(req.scope, body.razorpay_payment_id, "client_callback")
    }
    checking = checked.verdict === "not_yet"
  } catch (error) {
    if (error instanceof MedusaError) throw error
    // The customer has paid. The webhook and the minute job do the same work, so they only have to wait
    checking = true
    if (!(error instanceof TryLater || error instanceof RazorpayError)) {
      req.scope
        .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
        .error(`${ROUTE}: ${scrubText(String(error))}`)
    }
  }
  await answer(checking)
}
