import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { SEND_EVENT, deliverMessage } from "../messaging/queue"

/** Sends queued messages to customers (Task 4.1). An error here makes the queue try again, 3 times in all. */
export default async function messageSend({
  event: { data },
  container,
}: SubscriberArgs<{ id: string; sealed: string }>): Promise<void> {
  await deliverMessage(container, data)
}

export const config: SubscriberConfig = {
  event: SEND_EVENT,
  context: { subscriberId: "message-send" },
}
