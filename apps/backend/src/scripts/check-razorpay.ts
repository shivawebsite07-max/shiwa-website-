/**
 * Proves that the Razorpay test keys in .env work: makes one test order of ₹1 twice (it must be the same one) and reads it.
 * No money moves, and nothing about a customer is sent.
 *
 * Run (with `pnpm dev:up` running):   pnpm razorpay:check
 */
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { letterId } from "../lib/letter-id"
import { RazorpayClient, razorpayConfig, RazorpayError } from "../lib/razorpay"

const HELP: Partial<Record<RazorpayError["kind"], string>> = {
  keys: "The key id and the secret don't belong together, or were replaced. Copy both again from Razorpay's dashboard (Test mode).",
  no_answer: "Is this computer online?",
  busy: "Razorpay has a problem right now. Try again in a few minutes.",
}

export default async function checkRazorpay({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const stop = (message: string) => new MedusaError(MedusaError.Types.UNEXPECTED_STATE, message)
  const config = razorpayConfig(process.env)
  if (!config) {
    throw stop("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are empty in .env. See .env.example.")
  }
  if (!config.keyId.startsWith("rzp_test_")) throw stop("This check is only for test keys.")
  const client = new RazorpayClient(config)
  const order = {
    attemptId: letterId("att"),
    cartId: "check",
    holdId: "check",
    amountPaise: 100,
  }
  try {
    const first = await client.createOrder(order)
    const second = await client.createOrder(order)
    if (first.id !== second.id) throw stop("Razorpay made two orders for one receipt. Tell Claude.")
    await client.paymentsOf(first.id)
    logger.info(`Razorpay works (test mode): order ${first.id} of ₹1 was made and read.`)
  } catch (error) {
    if (!(error instanceof RazorpayError)) throw error
    throw stop(`${error.message}. ${HELP[error.kind] ?? ""}`.trim())
  }
}
