import type { Sql } from "../lib/db"
import { fromMedusaAmount, formatINR, type Paise } from "../lib/money"

export type AboveMrp = { variant_id: string; sku: string | null; price: Paise; mrp: Paise }

/**
 * Selling prices above the printed MRP (illegal under Legal Metrology), for the given variants. Looks at the
 * normal price and at every price list that has not ended. The comparison runs in Postgres on exact numerics.
 */
export async function findPricesAboveMrp(sql: Sql, variantIds: string[]): Promise<AboveMrp[]> {
  if (variantIds.length === 0) return []
  const rows = await sql<{ variant_id: string; sku: string | null; amount: string; mrp: string }>(
    `select d.variant_id, v.sku, p.amount::text as amount, d.mrp_paise::text as mrp
     from jewellery_variant_details d
     join product_variant v on v.id = d.variant_id and v.deleted_at is null
     join product_variant_price_set l on l.variant_id = d.variant_id and l.deleted_at is null
     join price p on p.price_set_id = l.price_set_id and p.deleted_at is null and p.currency_code = 'inr'
     left join price_list pl on pl.id = p.price_list_id
     where d.variant_id = any(?) and d.deleted_at is null and p.amount * 100 > d.mrp_paise
       and (p.price_list_id is null
            or (pl.deleted_at is null and (pl.ends_at is null or pl.ends_at > now())))`,
    [variantIds],
  )
  return rows.map((row) => ({
    variant_id: row.variant_id,
    sku: row.sku,
    price: fromMedusaAmount(row.amount),
    mrp: Number(row.mrp),
  }))
}

export function describeAboveMrp(found: AboveMrp[]): string {
  return found
    .map(
      (f) => `${f.sku ?? f.variant_id}: ${formatINR(f.price)} is above the MRP ${formatINR(f.mrp)}`,
    )
    .join("; ")
}

/** ₹1 is also the least that Razorpay takes. Medusa itself accepts ₹0 and prices below it, and the piece could be ordered for nothing. */
export const LOWEST_PRICE_RUPEES = 1

export const isTooLow = (amount: number | string): boolean => Number(amount) < LOWEST_PRICE_RUPEES

export const describeTooLow = (name: string, amount: number | string): string =>
  `${name}: ₹${amount} is too low, the lowest price is ₹${LOWEST_PRICE_RUPEES}`

/** Prices that Medusa accepts but nobody can pay: below ₹1, or such as ₹10.005 (CLAUDE.md rule 1: whole paise only). */
export async function findImpossiblePrices(sql: Sql, variantIds: string[]): Promise<string[]> {
  const rows = await sql<{ name: string; amount: string }>(
    `select coalesce(v.sku, v.id) as name, p.amount::text as amount from product_variant v
     join product_variant_price_set l on l.variant_id = v.id and l.deleted_at is null
     join price p on p.price_set_id = l.price_set_id and p.deleted_at is null and p.currency_code = 'inr'
     where v.id = any(?) and (p.amount < ? or p.amount * 100 <> trunc(p.amount * 100))`,
    [variantIds, LOWEST_PRICE_RUPEES],
  )
  return rows.map(({ name, amount }) =>
    isTooLow(amount)
      ? describeTooLow(name, amount)
      : `${name}: ₹${amount} has more than 2 decimals`,
  )
}

/** Prices of one price list, for when an ended sale is opened again: its prices count again from then on. */
export async function pricesOfList(sql: Sql, priceListId: string): Promise<WantedPrice[]> {
  return sql<WantedPrice>(
    `select l.variant_id, p.amount::text as amount, p.currency_code from price p
     join product_variant_price_set l on l.price_set_id = p.price_set_id and l.deleted_at is null
     where p.price_list_id = ? and p.deleted_at is null`,
    [priceListId],
  )
}

export type WantedPrice = { variant_id: string; amount: number | string; currency_code: string }

/** The same check for prices that are not saved yet (price-list requests). */
export async function findWantedAboveMrp(sql: Sql, prices: WantedPrice[]): Promise<AboveMrp[]> {
  const inr = prices.filter((p) => p.currency_code.toLowerCase() === "inr")
  if (inr.length === 0) return []
  const rows = await sql<{ variant_id: string; sku: string | null; mrp: string }>(
    `select d.variant_id, v.sku, d.mrp_paise::text as mrp from jewellery_variant_details d
     join product_variant v on v.id = d.variant_id
     where d.variant_id = any(?) and d.deleted_at is null`,
    [inr.map((p) => p.variant_id)],
  )
  const mrps = new Map(rows.map((row) => [row.variant_id, row]))
  return inr.flatMap((p) => {
    const row = mrps.get(p.variant_id)
    if (!row) return []
    const price = fromMedusaAmount(p.amount)
    return price > Number(row.mrp)
      ? [{ variant_id: p.variant_id, sku: row.sku, price, mrp: Number(row.mrp) }]
      : []
  })
}
