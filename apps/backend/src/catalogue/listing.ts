/**
 * The product listing (Task 3.5; PRD §13 filters and sorting, PL-01..PL-07). Two SQL statements for any page
 * size: one for the cards, one for the filter counts. Stock is read live from Medusa's inventory tables.
 */
import {
  COLOURS,
  FINISHES,
  OCCASIONS,
  SIZES,
  STONES,
  STYLES,
  discountPercent,
  productPath,
} from "../lib/catalogue"
import type { Sql, SqlValue } from "../lib/db"
import { readSetting, type Setting } from "../settings"

export const SORTS = [
  "featured",
  "newest",
  "bestselling",
  "price_asc",
  "price_desc",
  "biggest_discount",
  "top_rated",
] as const
export type Sort = (typeof SORTS)[number]

export type Filters = {
  category?: string[]
  style?: string[]
  occasion?: string[]
  finish?: string[]
  stones?: string[]
  colour?: string[]
  size?: string[]
  /** paise */
  min_price?: number
  /** paise */
  max_price?: number
  /** at least this % off */
  min_discount?: number
  in_stock?: boolean
  origin?: "india" | "imported"
  /** ISO codes, e.g. ["CN"]: imported pieces by country (Legal Metrology Rule 6(10A)) */
  country?: string[]
  new_within_days?: number
  bestseller?: boolean
  on_sale?: boolean
}

export type Scope = {
  /** Sales channels of the publishable key: only their products and their stock location count */
  salesChannelIds: string[]
  /** Rule of a collection page: always applies, on top of what the shopper picks */
  rule?: Filters
  /** Only these products (search results), kept in this order when no other sort is asked for */
  productIds?: string[]
}

type Part = { sql: string; values: SqlValue[] }
const part = (sql: string, ...values: SqlValue[]): Part => ({ sql, values })

/** A product matches when every filter in use matches; inside one filter, any chosen value will do. */
function conditions(f: Filters): Record<string, Part> {
  const parts: Record<string, Part> = {}
  if (f.category?.length) {
    parts.category = part(
      `p.category_ids && array(select id from product_category
         where handle = any(?) and deleted_at is null and is_active)`,
      f.category,
    )
  }
  if (f.style?.length) parts.style = part("p.styles && ?::text[]", f.style)
  if (f.occasion?.length) parts.occasion = part("p.occasions && ?::text[]", f.occasion)
  if (f.finish?.length) parts.finish = part("p.finish = any(?)", f.finish)
  if (f.stones?.length) parts.stones = part("p.stones && ?::text[]", f.stones)
  if (f.colour?.length) parts.colour = part("p.colours && ?::text[]", f.colour)
  if (f.size?.length) {
    // With "in stock only", the chosen size itself must be in stock
    parts.size = part(`s.${f.in_stock ? "sizes_in_stock" : "sizes"} && ?::text[]`, f.size)
  }
  if (f.min_price !== undefined || f.max_price !== undefined) {
    parts.price = part(
      "p.price_paise between ? and ?",
      f.min_price ?? 0,
      f.max_price ?? Number.MAX_SAFE_INTEGER,
    )
  }
  if (f.min_discount) parts.discount = part("p.discount_bp >= ?", f.min_discount * 100)
  if (f.in_stock) parts.stock = part("s.sellable > 0")
  if (f.origin) parts.origin = part(`p.country_code ${f.origin === "india" ? "=" : "<>"} 'IN'`)
  if (f.country?.length) parts.country = part("p.country_code = any(?)", f.country)
  if (f.new_within_days) {
    parts.new = part("p.created_at > now() - make_interval(days => ?)", f.new_within_days)
  }
  if (f.bestseller) parts.bestseller = part("p.is_bestseller")
  if (f.on_sale) parts.on_sale = part("p.on_sale")
  return parts
}

/**
 * Live stock per product: stocked − reserved at the store's stock location, minus the bestseller buffer, which
 * never hides the last piece (C4). Variants without stock tracking count as always available.
 */
const STOCK_CTE = `
  variant_stock as (
    select v.product_id, v.size, v.rank,
      case when v.manage_inventory then greatest(coalesce(sum(l.stocked_quantity - l.reserved_quantity), 0), 0)::int
           else 100000 end as real_units
    from catalogue_variant v
    left join inventory_level l on l.inventory_item_id = v.inventory_item_id and l.deleted_at is null
      and l.location_id in (select stock_location_id from sales_channel_stock_location
                            where sales_channel_id = any(?) and deleted_at is null)
    group by v.variant_id
  ),
  stock as (
    select vs.product_id, sum(vs.real_units)::int as real_units,
      sum(${sellable("vs.real_units", "c.stock_buffer")})::int as sellable,
      array_agg(vs.size order by vs.rank) as sizes,
      coalesce(array_agg(vs.size order by vs.rank) filter (where vs.real_units > 0), '{}') as sizes_in_stock
    from variant_stock vs join catalogue_product c on c.product_id = vs.product_id
    group by vs.product_id
  )`

export function sellable(real: string, buffer: string): string {
  return `case when ${real} <= 0 then 0 else greatest(${real} - ${buffer}, 1) end`
}

function matchingCte(scope: Scope, filters: Filters): Part & { flags: string[] } {
  const own = conditions(filters)
  const always = [
    part("p.sales_channel_ids && ?::text[]", scope.salesChannelIds),
    ...Object.values(conditions(scope.rule ?? {})),
    ...(scope.productIds ? [part("p.product_id = any(?)", scope.productIds)] : []),
  ]
  const flags = Object.keys(own)
  return {
    flags,
    sql: `with ${STOCK_CTE},
      matching as materialized (
        select p.*, s.real_units, s.sellable, s.sizes, s.sizes_in_stock,
          (s.sellable > 0 or p.made_to_order_days is not null) as available
          ${flags.map((name) => `, (${own[name]?.sql}) as match_${name}`).join("")}
        from catalogue_product p join stock s on s.product_id = p.product_id
        where ${always.map((a) => a.sql).join(" and ")}
      )`,
    values: [
      scope.salesChannelIds,
      ...flags.flatMap((name) => own[name]?.values ?? []),
      ...always.flatMap((a) => a.values),
    ],
  }
}

const matchAll = (flags: string[], except?: string) => {
  const used = flags.filter((flag) => flag !== except)
  return used.length ? used.map((flag) => `match_${flag}`).join(" and ") : "true"
}

/** Every order ends with the product id, so pages never repeat or skip a product. */
const ORDER_BY: Record<Sort, string> = {
  featured: "featured_rank asc nulls last, is_bestseller desc, created_at desc",
  newest: "created_at desc",
  bestselling: "sales_count desc, is_bestseller desc, created_at desc",
  price_asc: "price_paise asc",
  price_desc: "price_paise desc",
  biggest_discount: "discount_bp desc, price_paise asc",
  // No reviews before Phase 2 (RV-02): bestselling order until then, never invented ratings
  top_rated: "sales_count desc, is_bestseller desc, created_at desc",
}

type CardRow = {
  product_id: string
  product_code: string
  handle: string
  name: string
  images: string[]
  price: number
  max_price: number
  mrp: number
  prior_price: number | null
  on_sale: boolean
  anti_tarnish: boolean
  is_bestseller: boolean
  made_to_order_days: number | null
  variant_group: string | null
  colours: string[]
  sizes: string[]
  sizes_in_stock: string[]
  real_units: number
  sellable: number
  created_at: Date
  total: number
}

export type StockInfo = {
  status: "in_stock" | "low_stock" | "made_to_order" | "out_of_stock"
  /** Real units left; only given when few are left */
  left?: number
  label: string
}

const UNTRACKED = 50_000

/** PD-08: always from real counts, never invented scarcity (CLAUDE.md rule 18). */
export function stockInfo(
  real: number,
  canSell: number,
  madeToOrderDays: number | null,
  lowStockThreshold: number,
): StockInfo {
  if (canSell <= 0) {
    return madeToOrderDays
      ? { status: "made_to_order", label: `Made to order in ${madeToOrderDays} days` }
      : { status: "out_of_stock", label: "Sold out" }
  }
  if (real < UNTRACKED && real <= lowStockThreshold) {
    // A unit kept back for the shop counter is still a unit, so the words say what the number means
    const label = canSell === real ? `Only ${real} left` : `Only ${canSell} left online`
    return { status: "low_stock", left: canSell, label }
  }
  return { status: "in_stock", label: "In stock" }
}

export type PriceBlock = {
  currency_code: "inr"
  /** All amounts are whole paise */
  price: number
  mrp: number
  discount_percent: number
  /** Lowest price in the 30 days before the current price began; present whenever a discount shows (PD-04) */
  prior_price_30d?: number
}

export function priceBlock(price: number, mrp: number, prior: number | null): PriceBlock {
  const percent = discountPercent(price, mrp)
  return {
    currency_code: "inr",
    price,
    mrp,
    discount_percent: percent,
    ...(price < mrp ? { prior_price_30d: prior ?? price } : {}),
  }
}

export type Card = PriceBlock & {
  id: string
  code: string
  name: string
  handle: string
  path: string
  images: string[]
  /** True when sizes have different prices; `price` is then the lowest */
  price_varies: boolean
  badges: { type: "new" | "bestseller" | "anti_tarnish" | "low_stock"; label: string }[]
  stock: StockInfo
  sizes: string[]
  sizes_in_stock: string[]
  colours: string[]
  variant_group: string | null
}

export function toCard(row: CardRow, settings: Setting<"catalogue">, now = new Date()): Card {
  const stock = stockInfo(
    row.real_units,
    row.sellable,
    row.made_to_order_days,
    settings.low_stock_threshold,
  )
  const badges: Card["badges"] = []
  if (stock.status === "low_stock") badges.push({ type: "low_stock", label: stock.label })
  if (now.getTime() - row.created_at.getTime() < settings.new_for_days * 86_400_000) {
    badges.push({ type: "new", label: "New" })
  }
  if (row.is_bestseller) badges.push({ type: "bestseller", label: "Bestseller" })
  if (row.anti_tarnish) badges.push({ type: "anti_tarnish", label: "Anti-tarnish" })
  return {
    id: row.product_id,
    code: row.product_code,
    name: row.name,
    handle: row.handle,
    path: productPath(row.handle),
    images: row.images.slice(0, 2),
    ...priceBlock(row.price, row.mrp, row.prior_price),
    price_varies: row.max_price !== row.price,
    badges,
    stock,
    sizes: row.sizes,
    sizes_in_stock: row.sizes_in_stock,
    colours: row.colours,
    variant_group: row.variant_group,
  }
}

export type ListingPage = { products: Card[]; total: number }

export async function listProducts(
  sql: Sql,
  scope: Scope,
  filters: Filters,
  page: { sort?: Sort; limit: number; offset: number },
): Promise<ListingPage> {
  const cte = matchingCte(scope, filters)
  const keepOrder = scope.productIds && !page.sort
  const order = keepOrder
    ? "array_position(?::text[], product_id)"
    : ORDER_BY[page.sort ?? "featured"]
  const rows = await sql<CardRow>(
    `${cte.sql},
     found as (select * from matching where ${matchAll(cte.flags)})
     select product_id, product_code, handle, name, images[1:2] as images, price_paise::float8 as price,
            max_price_paise::float8 as max_price, mrp_paise::float8 as mrp, prior_price_paise::float8 as prior_price,
            on_sale, anti_tarnish, is_bestseller, made_to_order_days, variant_group, colours, sizes,
            sizes_in_stock, real_units, sellable, created_at, (select count(*)::int from found) as total
     from found
     order by available desc, ${order}, product_id
     limit ? offset ?`,
    [...cte.values, ...(keepOrder ? [scope.productIds as string[]] : []), page.limit, page.offset],
  )
  let total = rows[0]?.total ?? 0
  if (rows.length === 0 && page.offset > 0) {
    // Past the last page: the count still has to be right
    const [count] = await sql<{ total: number }>(
      `${cte.sql} select count(*)::int as total from matching where ${matchAll(cte.flags)}`,
      cte.values,
    )
    total = count?.total ?? 0
  }
  const settings = await readSetting(sql, "catalogue")
  return { products: rows.map((row) => toCard(row, settings)), total }
}

export type FacetValue = { value: string; count: number }
export type Facets = {
  category: (FacetValue & { name: string; parent: string | null })[]
  style: FacetValue[]
  occasion: FacetValue[]
  finish: FacetValue[]
  stones: FacetValue[]
  colour: FacetValue[]
  size: FacetValue[]
  origin: FacetValue[]
  /** Countries of the imported pieces */
  country: (FacetValue & { name: string })[]
  discount: FacetValue[]
  in_stock: number
  price: { min: number; max: number } | null
}

const FIXED_ORDER: Record<string, readonly string[]> = {
  style: STYLES,
  occasion: OCCASIONS,
  finish: FINISHES,
  stones: STONES,
  colour: COLOURS,
  size: SIZES,
}

/**
 * How many products each filter value would show, given everything else that is chosen. A filter's own choice is
 * left out of its counts, so a shopper sees what adding a second colour would bring.
 */
export async function countFacets(sql: Sql, scope: Scope, filters: Filters): Promise<Facets> {
  const cte = matchingCte(scope, filters)
  const lists: [name: string, column: string][] = [
    ["style", "styles"],
    ["occasion", "occasions"],
    ["stones", "stones"],
    ["colour", "colours"],
    ["size", filters.in_stock ? "sizes_in_stock" : "sizes"],
    ["category", "category_ids"],
  ]
  const rows = await sql<{ facet: string; value: string | null; count: string }>(
    [
      cte.sql,
      lists
        .map(
          ([
            name,
            column,
          ]) => `select '${name}' as facet, value, count(distinct product_id)::text as count
           from matching, unnest(${column}) as value where ${matchAll(cte.flags, name)} group by value`,
        )
        .join(" union all "),
      `union all select 'finish', finish, count(*)::text from matching
         where ${matchAll(cte.flags, "finish")} group by finish`,
      `union all select 'country', country_code || country_name, count(*)::text from matching
         where country_code <> 'IN' and ${matchAll(cte.flags, "country")} group by country_code, country_name`,
      `union all select 'origin', case when country_code = 'IN' then 'india' else 'imported' end, count(*)::text
         from matching where ${matchAll(cte.flags, "origin")} group by 2`,
      `union all select 'discount', step::text, count(*)::text from matching, unnest(array[10, 20, 30]) as step
         where discount_bp >= step * 100 and ${matchAll(cte.flags, "discount")} group by step`,
      `union all select 'in_stock', null, count(*)::text from matching
         where sellable > 0 and ${matchAll(cte.flags, "stock")}`,
      `union all select 'min_price', null, min(price_paise)::text from matching where ${matchAll(cte.flags, "price")}`,
      `union all select 'max_price', null, max(price_paise)::text from matching where ${matchAll(cte.flags, "price")}`,
    ].join("\n"),
    cte.values,
  )
  const categories = await sql<{ id: string; handle: string; name: string; parent: string | null }>(
    `select c.id, c.handle, c.name, p.handle as parent from product_category c
     left join product_category p on p.id = c.parent_category_id
     where c.deleted_at is null and c.is_active and not c.is_internal
     order by coalesce(p.rank, c.rank), p.id nulls first, c.rank`,
  )
  const single = (name: string) => rows.find((row) => row.facet === name)?.count ?? null
  const values = (name: string): FacetValue[] => {
    const order = FIXED_ORDER[name]
    return rows
      .filter((row) => row.facet === name)
      .map((row) => ({ value: row.value ?? "", count: Number(row.count) }))
      .sort((a, b) =>
        order ? order.indexOf(a.value) - order.indexOf(b.value) : a.value.localeCompare(b.value),
      )
  }
  const categoryCounts = new Map(values("category").map((v) => [v.value, v.count]))
  const min = single("min_price")
  const max = single("max_price")
  return {
    category: categories.flatMap((c) => {
      const count = categoryCounts.get(c.id)
      return count ? [{ value: c.handle, name: c.name, parent: c.parent, count }] : []
    }),
    style: values("style"),
    occasion: values("occasion"),
    finish: values("finish"),
    stones: values("stones"),
    colour: values("colour"),
    size: values("size"),
    origin: values("origin"),
    // The 2-letter code and the name arrive together
    country: values("country").map((v) => ({
      value: v.value.slice(0, 2),
      name: v.value.slice(2),
      count: v.count,
    })),
    discount: values("discount"),
    in_stock: Number(single("in_stock") ?? 0),
    price: min === null || max === null ? null : { min: Number(min), max: Number(max) },
  }
}
