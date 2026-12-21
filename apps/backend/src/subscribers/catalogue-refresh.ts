import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import {
  ALL_TAGS,
  REINDEX_EVENT,
  REVALIDATE_EVENT,
  emitEvent,
  emitRevalidate,
} from "../catalogue/events"
import { refreshAllProducts, refreshProducts } from "../catalogue/indexer"
import { variantsOfPriceLists, variantsOfPrices } from "../catalogue/price-history"
import { sqlFrom, type Sql } from "../lib/db"

/**
 * Keeps price history, the listing index and the search documents up to date after any change to a product, its
 * prices or its categories, whoever made it (Tasks 3.4-3.6). Runs from the event queue, so a failure is retried;
 * the nightly check (src/jobs) catches anything that still slipped through.
 */
export default async function catalogueRefresh({
  event: { name, data },
  container,
}: SubscriberArgs<{ id?: string | string[] }>): Promise<void> {
  const ids = [data.id ?? []].flat()
  if (name === REINDEX_EVENT || name.startsWith("product-category.")) {
    // Synonyms, or the name, handle or "active" of a category: these touch many products
    await refreshAllProducts(container)
    await emitEvent(container, REVALIDATE_EVENT, { tags: ALL_TAGS })
    return
  }
  if (ids.length === 0) return
  const products = await productsBehind(sqlFrom(container), name, ids)
  await refreshProducts(container, products)
  await emitRevalidate(container, products)
}

async function productsBehind(sql: Sql, event: string, ids: string[]): Promise<string[]> {
  if (event.startsWith("product.")) return ids
  let variants = ids
  if (event.startsWith("price-list.")) variants = await variantsOfPriceLists(sql, ids)
  else if (event.startsWith("pricing.")) variants = await variantsOfPrices(sql, ids)
  const rows = await sql<{ product_id: string }>(
    "select distinct product_id from product_variant where id = any(?)",
    [variants],
  )
  return rows.map((row) => row.product_id)
}

export const config: SubscriberConfig = {
  event: [
    "product.created",
    "product.updated",
    "product.deleted",
    "product-variant.created",
    "product-variant.updated",
    "product-variant.deleted",
    "product-category.created",
    "product-category.updated",
    "product-category.deleted",
    // Module events: sent for every price written, whichever screen, workflow or import did it
    "pricing.price.created",
    "pricing.price.updated",
    "pricing.price.deleted",
    "price-list.created",
    "price-list.updated",
    "price-list.deleted",
    REINDEX_EVENT,
  ],
  context: { subscriberId: "catalogue-refresh" },
}
