import type { MedusaContainer } from "@medusajs/framework/types"

import { expireHolds } from "../checkout/expire-holds"
import { processPaymentEvent } from "../checkout/process-event"

/** So two runs rarely overlap. Overlapping is harmless: each hold and each event has one worker. */
const RUN_MS = 45_000
/** Webhooks are waited for by customers who have paid, so they get time in every run */
const HOLDS_MS = 25_000

/**
 * What is due in the checkout (ADR 0024, section 6). Every minute: unpaid holds that have ended, then payment webhooks whose next try is
 * due, or that the queue lost. TODO(Task 6.5): finish confirmations that stopped halfway, close unpaid orders.
 */
export default async function checkoutTimers(container: MedusaContainer): Promise<void> {
  const end = Date.now() + RUN_MS
  await expireHolds(container, { stopAt: Date.now() + HOLDS_MS })
  while (Date.now() < end && (await processPaymentEvent(container))) {
    // One after the other
  }
}

export const config = { name: "checkout-timers", schedule: "* * * * *" }
