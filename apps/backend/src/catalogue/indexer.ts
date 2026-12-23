/**
 * Builds the listing index and the search documents (Tasks 3.5 and 3.6, docs/adr/0008, 0011).
 *
 * `reindexProducts(ids)` reads everything about these products in a fixed number of queries and replaces their
 * rows. A product is listed only when it is published and has its jewellery details, an MRP and a price. Stock is
 * not copied here: listings read it live. Safe to run any number of times.
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { historyFor, syncPriceHistory } from "./price-history"
import { lowestPriceInPrevious30Days, priceTimeline } from "./prior-price"
import { normaliseText, synonymsFor, type SynonymGroup } from "./search-text"
import { readSetting } from "../settings"

type ProductRow = {
  product_id: string
  title: string
  handle: string
  description: string | null
  created_at: Date
  product_code: string
  variant_group: string | null
  styles: string[]
  occasions: string[]
  finish_plating: string
  base_metal: string
  stones: string[]
  colours: string[]
  set_contents: string
  anti_tarnish: boolean
  country_of_origin_code: string
  country_of_origin_name: string
  made_to_order_days: number | null
  is_bestseller: boolean
  featured_rank: number | null
  stock_buffer: number | null
  sales_channel_ids: string[] | null
  category_paths: string[] | null
  category_names: string[] | null
  images: string[] | null
}
type VariantRow = {
  variant_id: string
  product_id: string
  sku: string | null
  size: string
  colour: string | null
  rank: number
  manage_inventory: boolean
  mrp: string
  inventory_item_id: string | null
}

const BATCH = 200

export async function loadSynonyms(sql: Sql): Promise<SynonymGroup[]> {
  const rows = await sql<{ terms: string[] }>(
    "select terms from search_synonym where is_active and deleted_at is null order by label",
  )
  return rows.map((row) => row.terms)
}

export async function reindexProducts(
  container: MedusaContainer,
  productIds: string[],
  now = new Date(),
): Promise<{ listed: number; removed: number }> {
  const ids = [...new Set(productIds)]
  let listed = 0
  for (let start = 0; start < ids.length; start += BATCH) {
    listed += await reindexBatch(container, ids.slice(start, start + BATCH), now)
  }
  return { listed, removed: ids.length - listed }
}

async function reindexBatch(container: MedusaContainer, ids: string[], now: Date): Promise<number> {
  return inTransaction(container, async (sql) => {
    // Same product, one rebuild at a time: the last one always reads the newest data
    for (const id of [...ids].sort()) {
      await sql("select pg_advisory_xact_lock(hashtextextended(?, 0))", [`listing:${id}`])
    }
    const settings = await readSetting(sql, "catalogue")
    const products = await sql<ProductRow>(
      `select p.id as product_id, p.title, p.handle, p.description, p.created_at, d.product_code, d.variant_group,
              d.styles, d.occasions, d.finish_plating, d.base_metal, d.stones, d.colours, d.set_contents,
              d.anti_tarnish, d.country_of_origin_code, d.country_of_origin_name, d.made_to_order_days,
              d.is_bestseller, d.featured_rank, d.stock_buffer, ch.ids as sales_channel_ids,
              cat.paths as category_paths, cat.names as category_names, img.urls as images
       from product p
       join jewellery_product_details d on d.product_id = p.id and d.deleted_at is null
       left join lateral (
         select array_agg(sales_channel_id::text) as ids from product_sales_channel
         where product_id = p.id and deleted_at is null) ch on true
       left join lateral (
         select array_agg(c.mpath) as paths, array_agg(c.name || ' ' || coalesce(parent.name, '')) as names
         from product_category_product cp
         join product_category c on c.id = cp.product_category_id and c.deleted_at is null and c.is_active
         left join product_category parent on parent.id = c.parent_category_id
         where cp.product_id = p.id) cat on true
       left join lateral (
         select array_agg(url order by rank, id) as urls from image
         where product_id = p.id and deleted_at is null) img on true
       where p.id = any(?) and p.deleted_at is null and p.status = 'published'`,
      [ids],
    )
    const variants = await sql<VariantRow>(
      `select v.id as variant_id, v.product_id, v.sku, d.size, d.colour, coalesce(v.variant_rank, 0) as rank,
              v.manage_inventory, d.mrp_paise::text as mrp, inv.inventory_item_id
       from product_variant v
       join jewellery_variant_details d on d.variant_id = v.id and d.deleted_at is null
       left join lateral (
         select inventory_item_id::text from product_variant_inventory_item
         where variant_id = v.id and deleted_at is null order by created_at limit 1) inv on true
       where v.product_id = any(?) and v.deleted_at is null
       order by v.product_id, v.variant_rank, v.id`,
      [products.map((p) => p.product_id)],
    )
    const history = await historyFor(
      sql,
      variants.map((v) => v.variant_id),
    )
    const synonyms = await loadSynonyms(sql)

    const productRows: Record<string, unknown>[] = []
    const variantRows: Record<string, unknown>[] = []
    const documents: Record<string, unknown>[] = []
    for (const product of products) {
      const priced = variants
        .filter((v) => v.product_id === product.product_id)
        .flatMap((variant) => {
          const rows = history.get(variant.variant_id) ?? []
          const current = priceTimeline(rows).find(
            (s) => s.from <= now.getTime() && now.getTime() < s.to,
          )
          if (!current) return []
          return [
            {
              variant_id: variant.variant_id,
              product_id: product.product_id,
              inventory_item_id: variant.inventory_item_id,
              sku: variant.sku,
              size: variant.size,
              colour: variant.colour,
              rank: variant.rank,
              manage_inventory: variant.manage_inventory,
              price_paise: current.price,
              mrp_paise: Number(variant.mrp),
              prior_price_paise: lowestPriceInPrevious30Days(rows, now),
              on_sale: current.listId !== null,
            },
          ]
        })
      // The card shows the cheapest variant ("from ₹…" when prices differ)
      const [cheapest] = [...priced].sort(
        (a, b) => a.price_paise - b.price_paise || a.rank - b.rank,
      )
      if (!cheapest) continue
      variantRows.push(...priced)
      productRows.push({
        product_id: product.product_id,
        product_code: product.product_code,
        code_number: product.product_code.slice(-4),
        handle: product.handle,
        name: product.title,
        sales_channel_ids: product.sales_channel_ids ?? [],
        category_ids: [
          ...new Set((product.category_paths ?? []).flatMap((p) => p.split("."))),
        ].filter(Boolean),
        variant_group: product.variant_group,
        styles: product.styles,
        occasions: product.occasions,
        finish: product.finish_plating,
        stones: product.stones,
        colours: product.colours,
        country_code: product.country_of_origin_code,
        country_name: product.country_of_origin_name,
        anti_tarnish: product.anti_tarnish,
        is_bestseller: product.is_bestseller,
        featured_rank: product.featured_rank,
        stock_buffer:
          product.stock_buffer ?? (product.is_bestseller ? settings.bestseller_buffer_default : 0),
        made_to_order_days: product.made_to_order_days,
        images: product.images ?? [],
        price_paise: cheapest.price_paise,
        max_price_paise: Math.max(...priced.map((v) => v.price_paise)),
        mrp_paise: cheapest.mrp_paise,
        prior_price_paise: cheapest.prior_price_paise,
        on_sale: cheapest.on_sale,
        discount_bp: discountBasisPoints(cheapest.price_paise, cheapest.mrp_paise),
        created_at: product.created_at.toISOString(),
      })
      documents.push(searchDocument(product, synonyms))
    }

    const listed = productRows.map((row) => String(row.product_id))
    await sql(
      "delete from catalogue_product where product_id = any(?) and not (product_id = any(?))",
      [ids, listed],
    )
    await writeRows(sql, productRows, variantRows, documents)
    return listed.length
  })
}

/** Hundredths of a percent, rounded down, for sorting and the 10/20/30% filters. */
function discountBasisPoints(price: number, mrp: number): number {
  return price >= mrp ? 0 : Number((BigInt(mrp - price) * 10_000n) / BigInt(mrp))
}

function searchDocument(product: ProductRow, synonyms: SynonymGroup[]): Record<string, unknown> {
  const title = normaliseText(product.title)
  const kind = normaliseText(
    [...(product.category_names ?? []), ...product.stones, ...product.styles].join(" "),
  )
  const facts = normaliseText(
    [
      ...product.occasions,
      ...product.colours,
      product.finish_plating,
      product.base_metal,
      product.set_contents,
      product.anti_tarnish ? "anti tarnish" : "",
    ].join(" "),
  )
  return {
    product_id: product.product_id,
    name: product.title,
    title: `${title} ${normaliseText(product.product_code)}`,
    kind,
    facts,
    // Synonyms of the name and kind only: the description mentions too many other things
    synonyms: synonymsFor(`${title} ${kind}`, synonyms).join(" "),
    fuzzy_text: [...new Set(`${title} ${kind}`.split(" "))].join(" "),
  }
}

/** Column lists come from this file only. Values travel as one JSON binding. */
async function writeRows(
  sql: Sql,
  products: Record<string, unknown>[],
  variants: Record<string, unknown>[],
  documents: Record<string, unknown>[],
): Promise<void> {
  if (products.length === 0) return
  const columns = Object.keys(products[0] as object)
  await sql(
    `insert into catalogue_product (${columns.join(", ")}, indexed_at)
     select ${columns.join(", ")}, now() from jsonb_populate_recordset(null::catalogue_product, ?::jsonb)
     on conflict (product_id) do update set
       ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}, indexed_at = now()`,
    [JSON.stringify(products)],
  )
  await sql("delete from catalogue_variant where product_id = any(?)", [
    products.map((p) => String(p.product_id)),
  ])
  await sql(
    "insert into catalogue_variant select * from jsonb_populate_recordset(null::catalogue_variant, ?::jsonb)",
    [JSON.stringify(variants)],
  )
  await sql(
    `insert into search_document (product_id, name, document, fuzzy_text)
     select product_id, name,
            setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', kind), 'B')
              || setweight(to_tsvector('english', facts), 'C') || setweight(to_tsvector('english', synonyms), 'D'),
            fuzzy_text
     from jsonb_to_recordset(?::jsonb)
       as r(product_id text, name text, title text, kind text, facts text, synonyms text, fuzzy_text text)
     on conflict (product_id) do update
       set name = excluded.name, document = excluded.document, fuzzy_text = excluded.fuzzy_text`,
    [JSON.stringify(documents)],
  )
}

/** Prices first, then the index: the usual refresh after any change to these products. */
export async function refreshProducts(
  container: MedusaContainer,
  productIds: string[],
): Promise<void> {
  if (productIds.length === 0) return
  const sql = sqlFrom(container)
  const variants = await sql<{ id: string }>(
    // Deleted variants too, so their history rows get closed
    "select id from product_variant where product_id = any(?)",
    [productIds],
  )
  await syncPriceHistory(
    container,
    variants.map((v) => v.id),
  )
  await reindexProducts(container, productIds)
}

/** Everything, for the nightly check and after a change to the synonyms or the categories. */
export async function refreshAllProducts(container: MedusaContainer): Promise<number> {
  const sql = sqlFrom(container)
  const rows = await sql<{ id: string }>(
    "select id from product union select product_id from catalogue_product",
  )
  const ids = rows.map((row) => row.id)
  for (let start = 0; start < ids.length; start += BATCH) {
    await refreshProducts(container, ids.slice(start, start + BATCH))
  }
  return ids.length
}

/** Units sold per product, for the "Bestselling" sort (cancelled and draft orders don't count). */
export async function refreshSalesCounts(container: MedusaContainer): Promise<void> {
  const sql = sqlFrom(container)
  const { bestselling_days } = await readSetting(sql, "catalogue")
  await sql(
    `with sold as (
       select li.product_id, sum(oi.quantity)::int as units
       from order_item oi
       join order_line_item li on li.id = oi.item_id and li.deleted_at is null
       join "order" o on o.id = oi.order_id and o.version = oi.version
       where oi.deleted_at is null and o.deleted_at is null and o.canceled_at is null and not o.is_draft_order
         and o.created_at > now() - make_interval(days => ?)
       group by li.product_id
     )
     update catalogue_product c set sales_count = coalesce(s.units, 0)
     from catalogue_product c2 left join sold s on s.product_id = c2.product_id
     where c.product_id = c2.product_id and c.sales_count <> coalesce(s.units, 0)`,
    [bestselling_days],
  )
}
