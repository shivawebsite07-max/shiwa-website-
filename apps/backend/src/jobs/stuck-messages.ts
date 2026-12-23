import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { alertOwner } from "../lib/owner-alerts"
import { MESSAGES_MODULE } from "../modules/messages"
import type MessagesModuleService from "../modules/messages/service"

/** Finds messages that a crash or a stopped queue left behind, and tells the owner (Task 4.1, rule 9). */
export default async function stuckMessages(container: MedusaContainer): Promise<void> {
  const count = await container.resolve<MessagesModuleService>(MESSAGES_MODULE).closeStuckMessages()
  if (count === 0) return
  await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
    severity: "warning",
    key: "message:stuck",
    title: `${count} message(s) to customers got stuck`,
    details: "They were not tried again. If this repeats, check the server and the queue.",
  })
}

export const config = { name: "stuck-messages", schedule: "*/10 * * * *" }
