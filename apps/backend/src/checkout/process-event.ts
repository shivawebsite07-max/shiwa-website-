/**
 * Works through the saved payment webhooks (Task 6.3; ADR 0024, 4.3; T29, T39). An event only says "look at this payment": we look at how
 * the payment is now, so the order in which events arrive doesn't matter, and neither does seeing one twice.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { RazorpayError, razorpayFrom, UNREADABLE } from "../lib/razorpay"
import { syncRefunds } from "../refunds/send"
import { confirmOrderFromPayment, TryLater } from "./confirm-payment"
import {
  claimEvent,
  closeEvent,
  MAX_TRIES,
  RETRY_MINUTES,
  tryEventAgain,
  type ClaimedEvent,
} from "./payment-events"

/** Another try can't help. */
class NoUse extends Error {
  override name = "NoUse"
}

async function work(
  container: MedusaContainer,
  logger: Logger,
  { type, paymentId, disputeId }: ClaimedEvent,
): Promise<string> {
  switch (type) {
    case "payment.captured":
    case "order.paid": {
      if (!paymentId) throw new NoUse("The message names no payment")
      const result = await confirmOrderFromPayment(container, paymentId, "webhook")
      if (result === "not_yet") throw new TryLater("Razorpay hasn't captured the money yet")
      return result
    }
    // A failed payment can still succeed, and an authorized one is captured by Razorpay itself
    case "payment.authorized":
    case "payment.failed":
      return "noted"
    // The message only says "look": how the refund is now decides (T39)
    case "refund.created":
    case "refund.processed":
    case "refund.failed": {
      if (!paymentId) throw new NoUse("The message names no payment")
      const client = razorpayFrom(process.env)
      if (!client) throw new TryLater("The Razorpay keys aren't set")
      return syncRefunds(container, client, paymentId)
    }
    case UNREADABLE:
      throw new NoUse("The message can't be read")
  }
  if (type.startsWith("payment.dispute.")) {
    await alertOwner(logger, {
      severity: "critical",
      key: `${type}:${disputeId}`,
      title: "A customer's bank disputes a payment",
      details: `${type}, dispute ${disputeId}, payment ${paymentId}. Open Disputes in Razorpay's dashboard and answer before its date.`,
    })
    return "noted"
  }
  return "ignored"
}

const isOurs = (error: unknown): error is Error =>
  error instanceof TryLater || error instanceof NoUse || error instanceof RazorpayError

/** Works on this event, or on the one that waits longest. False when nothing is due. Never throws for a problem of the event. */
export async function processPaymentEvent(
  container: MedusaContainer,
  id: string | null = null,
): Promise<boolean> {
  const sql = sqlFrom(container)
  const event = await claimEvent(sql, id)
  if (!event) return false
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const about = `Payment event ${event.id} (${event.type})`
  try {
    // More tries than there are: the last worker died on it
    if (event.tries > MAX_TRIES) throw new NoUse("The work was interrupted each time")
    const result = await work(container, logger, event)
    await closeEvent(sql, event, { status: "done", result })
    logger.info(`${about}: ${result}`)
  } catch (error) {
    // Only texts of our own are saved and shown to staff. Other errors can hold anything: they go to the log, scrubbed
    const reason = isOurs(error) ? error.message : "Unexpected error, see the log"
    if (!isOurs(error)) logger.error(`${about}: ${errorNote(error)}`)
    if (error instanceof RazorpayError && (error.kind === "keys" || error.kind === "odd_answer")) {
      await alertOwner(logger, {
        severity: "critical",
        key: `razorpay:${error.kind}`,
        title: "Payments can't be checked at Razorpay",
        details: `${reason}. The shop goes on trying.`,
      })
    }
    const minutes = error instanceof NoUse ? undefined : RETRY_MINUTES[event.tries - 1]
    if (minutes !== undefined) {
      logger.warn(`${about}: try ${event.tries} failed (${reason}), again in ${minutes} min`)
      await tryEventAgain(sql, event, minutes, reason)
      return true
    }
    // First the alert: if we stop in between, it comes twice rather than never
    await alertOwner(logger, {
      severity: "critical",
      key: `payment_event:failed:${event.id}`,
      title: "A message about a payment could not be handled",
      details: `${event.type}, payment ${event.paymentId ?? "unknown"}. Reason: ${reason}. It isn't tried again. Look the payment up in Razorpay's dashboard.`,
    })
    await closeEvent(sql, event, { status: "failed", error: reason })
  }
  return true
}
