import type { MedusaContainer } from "@medusajs/framework/types"

import { processPaymentEvent } from "../checkout/process-event"

/** So two runs rarely overlap. Overlapping is harmless: each event has one worker. */
const RUN_MS = 45_000

/**
 * What is due in the checkout (ADR 0024, section 6). Every minute: payment webhooks whose next try is due, or that the queue lost.
 * TODO(Task 6.4): end holds. TODO(Task 6.5): finish confirmations that stopped halfway, close unpaid orders.
 */
export default async function checkoutTimers(container: MedusaContainer): Promise<void> {
  const end = Date.now() + RUN_MS
  while (Date.now() < end && (await processPaymentEvent(container))) {
    // One after the other
  }
}

export const config = { name: "checkout-timers", schedule: "* * * * *" }
