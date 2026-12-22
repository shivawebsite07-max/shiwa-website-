import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

/**
 * Sent whenever something a shopper sees has changed. `tags` name the cached pages to refresh: the storefront's
 * pages carry the same tags (Phase 4) and Cloudflare is purged by them (Phase 2B). Design: docs/adr/0008.
 */
export const REVALIDATE_EVENT = "catalogue.revalidate"

/** On every listing, search and collection answer. */
export const LISTING_TAG = "catalogue"
/** Every listing and every product page */
export const ALL_TAGS = [LISTING_TAG, "products"]
export const productTag = (productId: string): string => `product-${productId}`

export async function emitEvent(
  container: MedusaContainer,
  name: string,
  data: Record<string, unknown>,
): Promise<void> {
  await container.resolve(Modules.EVENT_BUS).emit({ name, data })
}

export async function emitRevalidate(
  container: MedusaContainer,
  productIds: string[],
): Promise<void> {
  if (productIds.length === 0) return
  // Past 50 products, the tag for all products says the same in less space
  const tags =
    productIds.length > 50 ? ALL_TAGS : [LISTING_TAG, ...[...new Set(productIds)].map(productTag)]
  await emitEvent(container, REVALIDATE_EVENT, { tags })
}

/** The synonyms changed: rebuild every search document. */
export const REINDEX_EVENT = "catalogue.reindex"
