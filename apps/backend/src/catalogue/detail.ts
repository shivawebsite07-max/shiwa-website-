/** One product for its page: details, sizes with live stock, price block, photos and sister colours (Task 3.5). */
import { categoryPath, decigramsToGrams, youtubeVideoId } from "../lib/catalogue"
import type { Sql } from "../lib/db"
import { readSetting } from "../settings"
import {
  listProducts,
  priceBlock,
  sellable,
  stockInfo,
  type Card,
  type PriceBlock,
  type StockInfo,
} from "./listing"

export type ProductDetail = Card & {
  description: string
  all_images: { url: string; alt: string }[]
  video_id: string | null
  variants: (PriceBlock & {
    id: string
    sku: string | null
    size: string
    colour: string | null
    weight_g: string
    stock: StockInfo
    /** Only while a sale price is shown that really ends then; the only thing a countdown may use (OF-03) */
    sale_ends_at?: Date
  })[]
  details: Record<string, unknown>
  categories: { name: string; path: string }[]
  /** The same design in other colours */
  siblings: Card[]
  seo: { title: string; description: string }
}

type DetailRow = Record<string, unknown> & {
  description: string | null
  images: string[]
  weight_dg: number
  video_url: string | null
  seo_title: string | null
  seo_description: string | null
  made_to_order_days: number | null
  variant_group: string | null
}

export async function productDetail(
  sql: Sql,
  salesChannelIds: string[],
  handle: string,
): Promise<ProductDetail | null> {
  const [found] = await sql<{ product_id: string }>(
    "select product_id from catalogue_product where handle = ? and sales_channel_ids && ?::text[]",
    [handle, salesChannelIds],
  )
  if (!found) return null
  const id = found.product_id
  const [{ products }, [row], variants, categories] = await Promise.all([
    listProducts(sql, { salesChannelIds, productIds: [id] }, {}, { limit: 1, offset: 0 }),
    sql<DetailRow>(
      `select p.description, c.images, d.styles, d.occasions, d.finish_plating, d.base_metal, d.stones, d.colours,
              d.set_contents, d.net_quantity_text, d.weight_dg, d.dimensions_text, d.closure, d.anti_tarnish,
              d.country_of_origin_name, d.maker_importer_name_address, d.disclosure_line, d.returnable,
              d.made_to_order_days, d.video_url, d.care_notes, d.seo_title, d.seo_description, c.variant_group
       from catalogue_product c join product p on p.id = c.product_id
       join jewellery_product_details d on d.product_id = c.product_id where c.product_id = ?`,
      [id],
    ),
    sql<{
      variant_id: string
      sku: string | null
      size: string
      colour: string | null
      price: number
      mrp: number
      prior: number | null
      weight_dg: number | null
      sale_ends_at: Date | null
      real_units: number
      can_sell: number
    }>(
      `select s.*, (${sellable("s.real_units", "s.stock_buffer")})::int as can_sell from (
         select v.variant_id, v.sku, v.size, v.colour, v.rank, v.price_paise::float8 as price,
                v.mrp_paise::float8 as mrp, v.prior_price_paise::float8 as prior, d.weight_dg, c.stock_buffer,
                (select l.ends_at from price_history h join price_list l on l.id = h.price_list_id
                 where h.variant_id = v.variant_id and h.price_type = 'sale' and h.valid_from <= now()
                   and coalesce(h.valid_to > now(), true) and h.deleted_at is null and l.ends_at > now()
                 limit 1) as sale_ends_at,
                case when v.manage_inventory then greatest(coalesce((
                  select sum(l.stocked_quantity - l.reserved_quantity) from inventory_level l
                  where l.inventory_item_id = v.inventory_item_id and l.deleted_at is null and l.location_id in (
                    select stock_location_id from sales_channel_stock_location
                    where sales_channel_id = any(?) and deleted_at is null)), 0), 0)::int else 100000 end as real_units
         from catalogue_variant v join catalogue_product c on c.product_id = v.product_id
         join jewellery_variant_details d on d.variant_id = v.variant_id
         where v.product_id = ?) s order by s.rank, s.variant_id`,
      [salesChannelIds, id],
    ),
    sql<{ name: string; handle: string; parent_name: string | null; parent_handle: string | null }>(
      `select c.name, c.handle, parent.name as parent_name, parent.handle as parent_handle
       from product_category_product cp
       join product_category c on c.id = cp.product_category_id and c.deleted_at is null and c.is_active
       left join product_category parent on parent.id = c.parent_category_id
       where cp.product_id = ?
       order by coalesce((c.metadata->>'curated')::boolean, false), c.id limit 1`,
      [id],
    ),
  ])
  const card = products[0]
  if (!card || !row) return null
  const {
    description,
    images,
    weight_dg,
    video_url,
    seo_title,
    seo_description,
    variant_group,
    ...details
  } = row

  let siblings: Card[] = []
  if (variant_group) {
    const others = await sql<{ product_id: string }>(
      `select product_id from catalogue_product
       where variant_group = ? and product_id <> ? and sales_channel_ids && ?::text[] order by created_at, product_id`,
      [variant_group, id, salesChannelIds],
    )
    const page = await listProducts(
      sql,
      { salesChannelIds, productIds: others.map((o) => o.product_id) },
      {},
      { limit: 20, offset: 0 },
    )
    siblings = page.products
  }
  const { low_stock_threshold } = await readSetting(sql, "catalogue")
  const [category] = categories
  const text = description ?? ""
  return {
    ...card,
    description: text,
    all_images: images.map((url, index) => ({ url, alt: `${card.name}, photo ${index + 1}` })),
    video_id: video_url ? youtubeVideoId(video_url) : null,
    variants: variants.map((v) => ({
      id: v.variant_id,
      sku: v.sku,
      size: v.size,
      colour: v.colour,
      weight_g: decigramsToGrams(v.weight_dg ?? weight_dg),
      ...priceBlock(v.price, v.mrp, v.prior),
      stock: stockInfo(v.real_units, v.can_sell, row.made_to_order_days, low_stock_threshold),
      ...(v.sale_ends_at ? { sale_ends_at: v.sale_ends_at } : {}),
    })),
    details: { ...details, weight_g: decigramsToGrams(weight_dg) },
    categories: category
      ? [
          ...(category.parent_name && category.parent_handle
            ? [{ name: category.parent_name, path: categoryPath([category.parent_handle]) }]
            : []),
          {
            name: category.name,
            path: categoryPath(
              category.parent_handle
                ? [category.parent_handle, category.handle]
                : [category.handle],
            ),
          },
        ]
      : [],
    siblings,
    seo: {
      title: seo_title ?? `${card.name} | Shiva Jewel`,
      description: seo_description ?? shorten(text, 160),
    },
  }
}

/** Cut at a word, for search engines. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))}…`
}
