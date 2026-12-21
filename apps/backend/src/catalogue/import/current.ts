/**
 * Reads products from the shop as sheet products (Task 3.3). The import compares against this and the export
 * writes it, so what is exported can always be imported again without a change.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import {
  CATEGORY_TREE,
  SIZES,
  imageNumber,
  type ProductInput,
  type Size,
} from "../../lib/catalogue"
import { sqlFrom, type Sql } from "../../lib/db"
import { fromMedusaAmount } from "../../lib/money"

export type CurrentVariant = {
  id: string
  size: Size
  sku: string | null
  inventoryItemId: string | null
  hasLevel: boolean
  reserved: number
  allowBackorder: boolean
}
export type CurrentImage = { id: string; url: string; name: string; sha256: string | null }
export type CurrentProduct = {
  productId: string
  status: string
  deleted: boolean
  product: ProductInput
  variants: CurrentVariant[]
  images: CurrentImage[]
  /** The sheet has one price per product. True when sizes were given different prices in admin. */
  mixedPrices: boolean
  /** The product option that holds the sizes */
  sizeOptionId: string | null
  /** Sub-categories the sheet doesn't manage: Bridal and categories the owner made */
  otherCategoryIds: string[]
}

export type ShopContext = {
  salesChannelId: string
  locationId: string
  shippingProfileId: string | null
  /** "bangles-kadas/rajwadi-kadas" → category id */
  categoryIds: Map<string, string>
}

export async function shopContext(container: MedusaContainer): Promise<ShopContext> {
  const sql = sqlFrom(container)
  const [store] = await sql<{ channel: string | null; location: string | null }>(
    `select default_sales_channel_id as channel, default_location_id as location
     from store where deleted_at is null order by created_at limit 1`,
  )
  const [profile] = await sql<{ id: string }>(
    "select id from shipping_profile where type = 'default' and deleted_at is null order by created_at limit 1",
  )
  const categories = await sql<{ id: string; key: string }>(
    `select id, metadata->>'seed_key' as key from product_category
     where deleted_at is null and metadata->>'seed_key' is not null`,
  )
  if (!store?.channel || !store.location || categories.length === 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "The shop's sales channel, stock location or categories are missing. Run: pnpm db:seed",
    )
  }
  return {
    salesChannelId: store.channel,
    locationId: store.location,
    shippingProfileId: profile?.id ?? null,
    categoryIds: new Map(categories.map((c) => [c.key, c.id])),
  }
}

/** The seed key of a sheet category ("Bangles & Kadas" + "Rajwadi kadas" → "bangles-kadas/rajwadi-kadas"). */
export function categoryKey(category: string, subCategory: string): string | null {
  const main = CATEGORY_TREE.find((c) => c.name === category)
  const sub = main?.subs.find((s) => s.name === subCategory)
  return main && sub ? `${main.handle}/${sub.handle}` : null
}

const SHEET_CATEGORIES = new Map<string, { category: string; sub: string }>(
  CATEGORY_TREE.filter((c) => !c.curated).flatMap((c) =>
    c.subs.map((s) => [`${c.handle}/${s.handle}`, { category: c.name, sub: s.name }] as const),
  ),
)

type ProductRow = {
  id: string
  title: string
  handle: string
  description: string | null
  status: string
  deleted: boolean
  product_code: string
  variant_group: string | null
  styles: string[]
  occasions: string[]
  finish_plating: string
  base_metal: string
  stones: string[]
  colours: string[]
  set_contents: string
  net_quantity_text: string
  weight_dg: number
  dimensions_text: string | null
  closure: string | null
  anti_tarnish: boolean
  country_of_origin_code: string
  country_of_origin_name: string
  maker_importer_name_address: string
  hsn: string
  gst_rate_bp: number
  returnable: boolean
  made_to_order_days: number | null
  video_url: string | null
  care_notes: string
  seo_title: string | null
  seo_description: string | null
}
type VariantRow = {
  id: string
  product_id: string
  sku: string | null
  size: Size
  allow_backorder: boolean
  mrp: string
  amount: string | null
  inventory_item_id: string | null
  stocked: number | null
  reserved: number | null
}

/** Products with these codes (or all of them), deleted ones included: their codes are never given out again. */
export async function readCurrentProducts(
  sql: Sql,
  locationId: string,
  codes?: string[],
): Promise<Map<string, CurrentProduct>> {
  const rows = await sql<ProductRow>(
    `select p.id, p.title, p.handle, p.description, p.status, p.deleted_at is not null as deleted, d.product_code,
            d.variant_group, d.styles, d.occasions, d.finish_plating, d.base_metal, d.stones, d.colours,
            d.set_contents, d.net_quantity_text, d.weight_dg, d.dimensions_text, d.closure, d.anti_tarnish,
            d.country_of_origin_code, d.country_of_origin_name, d.maker_importer_name_address, d.hsn, d.gst_rate_bp,
            d.returnable, d.made_to_order_days, d.video_url, d.care_notes, d.seo_title, d.seo_description
     from jewellery_product_details d join product p on p.id = d.product_id
     ${codes ? "where d.product_code = any(?)" : ""}
     order by d.product_code`,
    codes ? [codes] : [],
  )
  const ids = rows.map((row) => row.id)
  const variants = await sql<VariantRow>(
    `select v.id, v.product_id, v.sku, d.size, v.allow_backorder, d.mrp_paise::text as mrp, pr.amount::text as amount,
            inv.inventory_item_id, l.stocked_quantity::float8 as stocked, l.reserved_quantity::float8 as reserved
     from product_variant v
     join jewellery_variant_details d on d.variant_id = v.id
     left join product_variant_price_set ps on ps.variant_id = v.id and ps.deleted_at is null
     left join lateral (
       select amount from price where price_set_id = ps.price_set_id and deleted_at is null
         and currency_code = 'inr' and price_list_id is null and coalesce(rules_count, 0) = 0
         and coalesce(min_quantity, 1) <= 1
       order by amount limit 1) pr on true
     left join lateral (
       select inventory_item_id::text from product_variant_inventory_item
       where variant_id = v.id and deleted_at is null order by created_at limit 1) inv on true
     left join inventory_level l on l.inventory_item_id = inv.inventory_item_id and l.location_id = ?
       and l.deleted_at is null
     where v.product_id = any(?) and v.deleted_at is null
     order by v.variant_rank, v.id`,
    [locationId, ids],
  )
  const images = await sql<{
    id: string
    product_id: string
    url: string
    name: string | null
    sha: string | null
  }>(
    `select id, product_id, url, metadata->>'source_name' as name, metadata->>'sha256' as sha from image
     where product_id = any(?) and deleted_at is null order by rank, id`,
    [ids],
  )
  const categories = await sql<{ product_id: string; id: string; key: string | null }>(
    `select cp.product_id, c.id, c.metadata->>'seed_key' as key from product_category_product cp
     join product_category c on c.id = cp.product_category_id and c.deleted_at is null
     where cp.product_id = any(?) order by c.rank, c.id`,
    [ids],
  )
  const options = await sql<{ product_id: string; id: string }>(
    `select l.product_id, o.id from product_product_option l
     join product_option o on o.id = l.product_option_id and o.deleted_at is null and o.title = 'Size'
     where l.product_id = any(?) and l.deleted_at is null`,
    [ids],
  )

  const result = new Map<string, CurrentProduct>()
  for (const row of rows) {
    const own = variants
      .filter((v) => v.product_id === row.id)
      .sort((a, b) => SIZES.indexOf(a.size) - SIZES.indexOf(b.size))
    const ownCategories = categories.filter((c) => c.product_id === row.id)
    const sheetCategory = ownCategories.find((c) => c.key && SHEET_CATEGORIES.has(c.key))
    const names = sheetCategory && SHEET_CATEGORIES.get(sheetCategory.key as string)
    const photos = namePhotos(
      row.product_code,
      images.filter((i) => i.product_id === row.id),
    )
    const [first] = own
    result.set(row.product_code, {
      productId: row.id,
      status: row.status,
      deleted: row.deleted,
      mixedPrices: new Set(own.map((v) => `${v.amount}/${v.mrp}`)).size > 1,
      sizeOptionId: options.find((o) => o.product_id === row.id)?.id ?? null,
      otherCategoryIds: ownCategories
        .filter((c) => !c.key || !SHEET_CATEGORIES.has(c.key))
        .map((c) => c.id),
      images: photos,
      variants: own.map((v) => ({
        id: v.id,
        size: v.size,
        sku: v.sku,
        inventoryItemId: v.inventory_item_id,
        hasLevel: v.stocked !== null,
        reserved: v.reserved ?? 0,
        allowBackorder: v.allow_backorder,
      })),
      product: {
        code: row.product_code,
        handle: row.handle,
        name: row.title,
        category: names?.category ?? "",
        subCategory: names?.sub ?? "",
        variantGroup: row.variant_group,
        styles: row.styles,
        occasions: row.occasions,
        finish: row.finish_plating,
        baseMetal: row.base_metal,
        stones: row.stones,
        colours: row.colours,
        setContents: row.set_contents,
        netQuantity: row.net_quantity_text,
        weightDecigrams: row.weight_dg,
        dimensions: row.dimensions_text,
        closure: row.closure,
        sizes: own.map((v) => ({ size: v.size, stock: v.stocked ?? 0 })),
        antiTarnish: row.anti_tarnish,
        // One price and MRP per sheet row; see `mixedPrices`
        mrpPaise: Number(first?.mrp ?? 0),
        pricePaise: first?.amount ? fromMedusaAmount(first.amount) : 0,
        hsn: row.hsn,
        gstRateBp: row.gst_rate_bp,
        country: { code: row.country_of_origin_code, name: row.country_of_origin_name },
        makerImporter: row.maker_importer_name_address,
        returnable: row.returnable,
        madeToOrderDays: row.made_to_order_days,
        images: photos.map((p) => p.name),
        videoUrl: row.video_url,
        description: row.description ?? "",
        careNotes: row.care_notes,
        seoTitle: row.seo_title,
        seoDescription: row.seo_description,
      },
    })
  }
  return result
}

/**
 * Photo names as in the sheet (SJ-NS-0142_01.jpg). Photos added or re-ordered by hand in admin have no usable
 * name, so then all of them are numbered by their place.
 */
function namePhotos(
  code: string,
  rows: { id: string; url: string; name: string | null; sha: string | null }[],
): CurrentImage[] {
  const numbers = rows.map((row) => (row.name ? imageNumber(row.name) : 0))
  const usable = numbers.every((n, i) => n > (i === 0 ? 0 : (numbers[i - 1] as number)))
  return rows.map((row, index) => {
    const extension = /\.(jpe?g|png|webp)$/i.exec(new URL(row.url).pathname)?.[1]?.toLowerCase()
    return {
      id: row.id,
      url: row.url,
      sha256: row.sha,
      name:
        usable && row.name
          ? row.name
          : `${code}_${String(index + 1).padStart(2, "0")}.${extension ?? "jpg"}`,
    }
  })
}
