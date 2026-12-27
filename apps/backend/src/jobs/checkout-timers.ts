import type { MedusaContainer } from "@medusajs/framework/types"

import { closeUnpaidOrders, expireHolds } from "../checkout/expire-holds"
import { remindToPay } from "../checkout/pay-reminder"
import { processPaymentEvent } from "../checkout/process-event"
import { finishUnfinished } from "../checkout/unfinished"
import { finishCancellations } from "../orders/cancel"
import { chaseCashOrders } from "../orders/cod-calls"
import { workOnRefunds } from "../refunds/due"

/** So two runs rarely overlap. Overlapping is harmless: each hold and each event has one worker. */
const RUN_MS = 50_000
const within = (seconds: number) => ({ stopAt: Date.now() + seconds * 1000 })

/**
 * What is due in the checkout (ADR 0024, section 6), every minute. First the people who have paid: orders that stopped halfway, then payment
 * webhooks whose next try is due or that the queue lost. Then unpaid holds that have ended, unpaid orders of 60 minutes,
 * cancelled orders that stopped halfway, refunds, cash orders that nobody confirms, and reminders.
 */
export default async function checkoutTimers(container: MedusaContainer): Promise<void> {
  const end = Date.now() + RUN_MS
  await finishUnfinished(container, within(12))
  const eventsUntil = Date.now() + 12_000
  while (Date.now() < eventsUntil && (await processPaymentEvent(container))) {
    // One after the other
  }
  await expireHolds(container, within(12))
  await closeUnpaidOrders(container, within(6))
  await finishCancellations(container, within(5))
  await workOnRefunds(container, within(10))
  await chaseCashOrders(container, within(5))
  await remindToPay(container, within(6))
  while (Date.now() < end && (await processPaymentEvent(container))) {
    // The rest, if there were many
  }
}

export const config = { name: "checkout-timers", schedule: "* * * * *" }
