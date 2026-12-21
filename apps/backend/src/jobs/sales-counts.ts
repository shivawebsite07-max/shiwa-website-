import type { MedusaContainer } from "@medusajs/framework/types"

import { refreshSalesCounts } from "../catalogue/indexer"

/** Units sold in the last 90 days, for the "Bestselling" sort (Task 3.5). */
export default async function salesCounts(container: MedusaContainer): Promise<void> {
  await refreshSalesCounts(container)
}

export const config = { name: "catalogue-sales-counts", schedule: "20 * * * *" }
