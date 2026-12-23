/**
 * Catalogue structure (Task 3.2; PRD §13): 8 main categories with their sub-categories, the "Other ways to shop"
 * collections and the search synonyms. Safe to run any number of times: it only adds what is missing. A category
 * the owner renamed, or a collection or synonym the owner edited or deleted, stays as the owner left it.
 *
 * Run: pnpm db:seed   (or: cd apps/backend && pnpm exec medusa exec ./src/scripts/seed-catalogue.ts)
 */
import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"

import { categoryPaths, recordPaths } from "../catalogue/paths"
import { cleanTerms } from "../catalogue/search-text"
import type { Filters, Sort } from "../catalogue/listing"
import { SETTINGS } from "../settings"
import { CATEGORY_TREE, OCCASIONS, STYLES, slugify } from "../lib/catalogue"
import { sqlFrom } from "../lib/db"
import { CATALOGUE_MODULE } from "../modules/catalogue"
import type CatalogueModuleService from "../modules/catalogue/service"

type CollectionSeed = {
  handle: string
  name: string
  kind: "occasion" | "style" | "price" | "smart"
  rule: Filters
  default_sort?: Sort
}

const rupees = (from: number, to?: number): Filters => ({
  min_price: from * 100,
  // Up to the last paisa before the next band, so no price falls between two bands
  ...(to === undefined ? {} : { max_price: to * 100 + 99 }),
})

/** All of these are rules; nobody has to keep the lists up to date (docs/adr/0008). */
export const COLLECTIONS: CollectionSeed[] = [
  {
    handle: "new-arrivals",
    name: "New arrivals",
    kind: "smart",
    // Follows the setting: src/subscribers/shop-settings.ts
    rule: { new_within_days: SETTINGS.catalogue.parse({}).new_for_days },
    default_sort: "newest",
  },
  {
    handle: "bestsellers",
    name: "Bestsellers",
    kind: "smart",
    // The owner marks a piece as bestseller on its product page; the order is by units sold
    rule: { bestseller: true },
    default_sort: "bestselling",
  },
  {
    handle: "sale",
    name: "Sale",
    kind: "smart",
    // Only pieces in a running sale (a price list), not everything priced below its MRP
    rule: { on_sale: true },
    default_sort: "biggest_discount",
  },
  ...OCCASIONS.map((name): CollectionSeed => ({
    handle: slugify(name),
    name,
    kind: "occasion",
    rule: { occasion: [name] },
  })),
  ...STYLES.map((name): CollectionSeed => ({
    handle: `${slugify(name)}-style`,
    name,
    kind: "style",
    rule: { style: [name] },
  })),
  { handle: "under-499", name: "Under ₹499", kind: "price", rule: rupees(0, 499) },
  { handle: "500-999", name: "₹500–999", kind: "price", rule: rupees(500, 999) },
  { handle: "1000-2499", name: "₹1,000–2,499", kind: "price", rule: rupees(1000, 2499) },
  { handle: "2500-4999", name: "₹2,500–4,999", kind: "price", rule: rupees(2500, 4999) },
  { handle: "5000-and-above", name: "₹5,000 and above", kind: "price", rule: rupees(5000) },
]

/** SR-03: Hindi/Hinglish spellings and common mistakes. The first word names the group in admin. */
export const SYNONYMS: string[][] = [
  ["jhumka", "jhumki", "jhumke", "jhumkas", "jhumkis"],
  ["kada", "kade", "kde", "kadaa", "kadas", "kara"],
  ["mangalsutra", "mangalsutr", "mangal sutra", "mangalsuta"],
  ["necklace", "haar", "neckless", "necklce", "neckles", "necklase"],
  ["american diamond", "ad", "cz", "a d"],
  ["moissanite", "mojonight", "mozonite", "moisanite", "mosonite"],
  ["pendant", "pandant", "pendent", "pandent"],
  ["choker", "chokar", "chocker"],
  ["rajwadi", "rajwada", "rajwari"],
  ["kundan", "kundun"],
  ["polki", "polky"],
  ["bangle", "bangal", "bangles", "chudi", "choodi", "chudiyan"],
  ["maang tikka", "tikka", "teeka", "mang tikka", "maangtikka"],
  ["payal", "anklet", "pajeb"],
  ["earring", "earrings", "ear ring", "bali"],
]

/** Category id per seed key ("bangles-kadas/rajwadi-kadas"), which never changes, unlike names and handles. */
export async function categoryIdsByKey(container: MedusaContainer): Promise<Map<string, string>> {
  const rows = await sqlFrom(container)<{ id: string; key: string }>(
    `select id, metadata->>'seed_key' as key from product_category
     where deleted_at is null and metadata->>'seed_key' is not null`,
  )
  return new Map(rows.map((row) => [row.key, row.id]))
}

export default async function seedCatalogue({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const catalogue = container.resolve<CatalogueModuleService>(CATALOGUE_MODULE)

  const known = await categoryIdsByKey(container)
  let added = 0
  const ensure = async (key: string, category: Record<string, unknown> & { name: string }) => {
    const existing = known.get(key)
    if (existing) return existing
    const { result } = await createProductCategoriesWorkflow(container).run({
      input: { product_categories: [{ is_active: true, is_internal: false, ...category }] },
    })
    const id = result[0]?.id as string
    known.set(key, id)
    added++
    return id
  }
  for (const [rank, main] of CATEGORY_TREE.entries()) {
    const parentId = await ensure(main.handle, {
      name: main.name,
      handle: main.handle,
      rank,
      metadata: { seed_key: main.handle, curated: main.curated },
    })
    for (const [subRank, sub] of main.subs.entries()) {
      const key = `${main.handle}/${sub.handle}`
      await ensure(key, {
        name: sub.name,
        handle: sub.handle,
        rank: subRank,
        parent_category_id: parentId,
        metadata: { seed_key: key, curated: main.curated, code_prefix: sub.prefix },
      })
    }
  }
  await recordPaths(container, await categoryPaths(container), "seed-catalogue")

  // Deleted ones count as existing: the owner removed them on purpose
  const collections = await catalogue.listShopCollections({}, { withDeleted: true, take: null })
  const handles = new Set(collections.map((c) => c.handle))
  const newCollections = COLLECTIONS.map((c, rank) => ({ ...c, rank })).filter(
    (c) => !handles.has(c.handle),
  )
  if (newCollections.length) await catalogue.createShopCollections(newCollections)

  const synonyms = await catalogue.listSearchSynonyms({}, { withDeleted: true, take: null })
  const labels = new Set(synonyms.map((s) => s.label))
  const newSynonyms = SYNONYMS.map((terms) => ({
    label: terms[0] as string,
    terms: cleanTerms(terms),
  })).filter((s) => !labels.has(s.label))
  if (newSynonyms.length) await catalogue.createSearchSynonyms(newSynonyms)

  logger.info(
    `seed-catalogue: done. Added ${added} categories, ${newCollections.length} collections, ${newSynonyms.length} synonym groups.`,
  )
}
