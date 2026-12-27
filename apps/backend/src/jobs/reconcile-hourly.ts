import type { MedusaContainer } from "@medusajs/framework/types"

import { syncShipments } from "../reconciliation/later"
import { checkRefunds } from "../refunds/due"

/** Every hour (Tasks 6.7, 7.2; PRD §10): parcels (from Phase 9 on) and refunds. */
export default async function reconcileHourly(container: MedusaContainer): Promise<void> {
  await syncShipments(container)
  await checkRefunds(container)
}

export const config = { name: "reconcile-hourly", schedule: "33 * * * *" }
