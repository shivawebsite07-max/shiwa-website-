import type { MedusaContainer } from "@medusajs/framework/types"

import { checkRefunds, syncShipments } from "../reconciliation/later"

/** Every hour (Task 6.7; PRD §10): parcels and refunds. They get their work in Phases 7 and 9. */
export default async function reconcileHourly(container: MedusaContainer): Promise<void> {
  await syncShipments(container)
  await checkRefunds(container)
}

export const config = { name: "reconcile-hourly", schedule: "33 * * * *" }
