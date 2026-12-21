import type { MedusaContainer } from "@medusajs/framework/types"

import { emitRevalidate } from "../catalogue/events"
import { refreshProducts } from "../catalogue/indexer"
import { variantsWithDueSales } from "../catalogue/price-history"
import { sqlFrom } from "../lib/db"

/**
 * Medusa sends no event when a scheduled price list starts or ends, so this looks every minute (Task 3.4). The
 * history row gets the planned time, not the minute this ran.
 */
export default async function scheduledSales(container: MedusaContainer): Promise<void> {
  const sql = sqlFrom(container)
  const variants = await variantsWithDueSales(sql, new Date())
  if (variants.length === 0) return
  const rows = await sql<{ product_id: string }>(
    "select distinct product_id from product_variant where id = any(?)",
    [variants],
  )
  const products = rows.map((row) => row.product_id)
  await refreshProducts(container, products)
  await emitRevalidate(container, products)
}

export const config = { name: "catalogue-scheduled-sales", schedule: "* * * * *" }
