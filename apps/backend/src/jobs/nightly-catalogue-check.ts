import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { removeOldImportFiles } from "../catalogue/import/job"
import { refreshAllProducts, refreshSalesCounts } from "../catalogue/indexer"
import { categoryPaths, productPaths, recordPaths } from "../catalogue/paths"
import { CATALOGUE_SETTINGS } from "../catalogue/settings"
import { sqlFrom } from "../lib/db"

/**
 * Compares everything with Medusa's own tables once a night and repairs what an event missed: price history,
 * listing, search, page addresses. Also removes old search logs and forgotten import files.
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
    CATALOGUE_SETTINGS.searchLogKeepDays,
  ])
  await removeOldImportFiles()
  logger.info(`Nightly catalogue check: ${count} products, ${moved.length} addresses corrected`)
}

// 03:40 in India (22:10 UTC), when the shop is quiet
export const config = { name: "catalogue-nightly-check", schedule: "10 22 * * *" }
