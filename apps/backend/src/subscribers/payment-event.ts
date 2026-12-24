import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { PAYMENT_EVENT_RECEIVED } from "../checkout/payment-events"
import { processPaymentEvent } from "../checkout/process-event"

/** Handles a payment webhook right after it was saved (Task 6.3). Later tries come from the job checkout-timers. */
export default async function paymentEvent({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>): Promise<void> {
  await processPaymentEvent(container, data.id)
}

export const config: SubscriberConfig = {
  event: PAYMENT_EVENT_RECEIVED,
  context: { subscriberId: "payment-event" },
}
