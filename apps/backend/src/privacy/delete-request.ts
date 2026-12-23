/** "Delete my account and data" (AC-05, T25): from the confirmed request to the queue. Design: docs/adr/0017. */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { loginsOf } from "../auth/codes"
import type { Receiver } from "../auth/receiver"
import { requireEnv } from "../lib/env"
import { letterId } from "../lib/letter-id"
import { seal } from "../lib/seal"
import { privacyOf } from "./consent"

export const ERASE_EVENT = "privacy.erase"
export const MAX_ERASE_ATTEMPTS = 3

/** Puts the work in the queue. The event holds only the number of the request. */
export async function queueErasure(container: MedusaContainer, id: string): Promise<void> {
  await container
    .resolve(Modules.EVENT_BUS)
    .emit({ name: ERASE_EVENT, data: { id } }, { attempts: MAX_ERASE_ATTEMPTS, removeOnFail: true })
}

/** Only after the customer proved with a code that they mean it. Logs them out everywhere. */
export async function requestErasure(
  container: MedusaContainer,
  customerId: string,
  confirmTo: Receiver,
): Promise<void> {
  const privacy = privacyOf(container)
  const id = letterId("erase")
  const request = await privacy.addErasure({
    id,
    customer_id: customerId,
    sealed_contact: seal(confirmTo, id, requireEnv(process.env, "COOKIE_SECRET")),
  })
  if (request.isNew) {
    await privacy.addEvent("deletion_requested", "customer", customerId, { request: id })
  }
  await loginsOf(container).endSessions(customerId, null)
  await queueErasure(container, request.id)
}
