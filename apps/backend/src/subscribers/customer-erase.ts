import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { ERASE_EVENT } from "../privacy/delete-request"
import { eraseCustomer } from "../privacy/erase"

/** Deletes a customer's data after they confirmed it (Task 4.5). An error here makes the queue try again. */
export default async function customerErase({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>): Promise<void> {
  await eraseCustomer(container, data.id)
}

export const config: SubscriberConfig = {
  event: ERASE_EVENT,
  context: { subscriberId: "customer-erase" },
}
