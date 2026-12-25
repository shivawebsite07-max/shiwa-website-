import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { describeAboveMrp, findImpossiblePrices, findPricesAboveMrp } from "../catalogue/mrp-check"
import { removeOldImportFiles } from "../catalogue/import/job"
import { refreshAllProducts, refreshSalesCounts } from "../catalogue/indexer"
import { categoryPaths, productPaths, recordPaths } from "../catalogue/paths"
import { SEARCH_LOG_KEEP_DAYS } from "../catalogue/settings"
import { sqlFrom } from "../lib/db"
import { alertOwner } from "../lib/owner-alerts"

/**
 * Compares everything with Medusa's own tables once a night and repairs what an event missed: price history,
 * listing, search, page addresses. Tells the owner about a price above its MRP (illegal) or below ₹1. Also removes old search logs and forgotten import files.
 */
export default async function nightlyCatalogueCheck(container: MedusaContainer): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const sql = sqlFrom(container)
  const count = await refreshAllProducts(container)
  await refreshSalesCounts(container)

  const products = await sql<{ id: string }>("select id from product where deleted_at is null")
  const paths = [
    ...(await productPaths(
      container,
      products.map((p) => p.id),
    )),
    ...(await categoryPaths(container)),
  ]
  const moved = await recordPaths(container, paths)

  await sql("delete from search_log where created_at < now() - make_interval(days => ?)", [
    SEARCH_LOG_KEEP_DAYS,
  ])
  await removeOldImportFiles()

  const variants = await sql<{ id: string }>(
    "select id from product_variant where deleted_at is null",
  )
  const variantIds = variants.map((v) => v.id)
  const above = await findPricesAboveMrp(sql, variantIds)
  if (above.length) {
    await alertOwner(logger, {
      severity: "critical",
      key: "price-above-mrp",
      title: `${above.length} price(s) above the MRP`,
      details: `${describeAboveMrp(above.slice(0, 10))}. Please correct them in admin today.`,
    })
  }
  const impossible = await findImpossiblePrices(sql, variantIds)
  if (impossible.length) {
    await alertOwner(logger, {
      severity: "critical",
      key: "price-impossible",
      title: `${impossible.length} price(s) that nobody can pay`,
      details: `${impossible.slice(0, 10).join("; ")}. Please correct them in admin today.`,
    })
  }
  logger.info(`Nightly catalogue check: ${count} products, ${moved.length} addresses corrected`)
}

// 03:40 in India (22:10 UTC), when the shop is quiet
export const config = { name: "catalogue-nightly-check", schedule: "10 22 * * *" }
