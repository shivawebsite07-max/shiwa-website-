import type { MedusaContainer } from "@medusajs/framework/types"

import { remindOfDisputes } from "../disputes/disputes"

/** Every morning (Task 7.5; PRD §11 "The owner submits it before the deadline"). Nothing is sent when no answer is due. */
export default async function disputeReminders(container: MedusaContainer): Promise<void> {
  await remindOfDisputes(container)
}

/** 10:15 in India */
export const config = { name: "dispute-reminders", schedule: "45 4 * * *" }
