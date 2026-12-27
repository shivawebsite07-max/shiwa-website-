import type { MedusaContainer } from "@medusajs/framework/types"

import { tellOwnerAboutRefunds } from "../refunds/due"

/** Every morning (Task 7.2; PRD §11): the owner's list of refunds. Nothing is sent on days without any. */
export default async function refundList(container: MedusaContainer): Promise<void> {
  await tellOwnerAboutRefunds(container)
}

/** 09:15 in India */
export const config = { name: "refund-list", schedule: "45 3 * * *" }
