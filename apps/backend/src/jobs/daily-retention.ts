import type { MedusaContainer } from "@medusajs/framework/types"

import { privacyOf } from "../privacy/consent"
import { queueErasure } from "../privacy/delete-request"
import { runRetention } from "../privacy/retention"

/** Deletes data that was kept long enough, and restarts deletions that got stuck (Task 4.5, PRD §19 and §20). */
export default async function dailyRetention(container: MedusaContainer): Promise<void> {
  for (const id of await privacyOf(container).reopenErasures()) await queueErasure(container, id)
  await runRetention(container)
}

/** 03:20 in India */
export const config = { name: "daily-retention", schedule: "50 21 * * *" }
