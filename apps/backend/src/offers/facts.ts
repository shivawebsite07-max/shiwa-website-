/** What the coupon rules need to know about a cart and its customer, from the database (Task 5.5, docs/adr/0022). */
import { phoneHash } from "../checkout/signals"
import type { Sql } from "../lib/db"
import { fromMedusaAmount, roundTogether, type Paise } from "../lib/money"
import { readSetting } from "../settings"
import { freeShipping } from "../shipping/options"
import type { Coupon, CouponFacts } from "./rules"

export type Line = {
  id: string
  product_id: string | null
  variant_id: string | null
  quantity: number
  /** All pieces of the line, GST included, before discounts */
  gross_paise: Paise
  discount_paise: Paise
  /** Off for products that the owner has marked as never discounted, in Medusa's product page */
  discountable: boolean
}

/** The lines of a cart, with the discount in whole paise that add up exactly. */
export async function cartLines(sql: Sql, cartId: string): Promise<Line[]> {
  const rows = await sql<{
    id: string
    product_id: string | null
    variant_id: string | null
    quantity: number
    price: string
    discount: string
    discountable: boolean
  }>(
    `select i.id, i.product_id, i.variant_id, i.quantity::float8 as quantity, i.unit_price::text as price, i.is_discountable as discountable,
            coalesce((select sum(a.amount) from cart_line_item_adjustment a
                      where a.item_id = i.id and a.deleted_at is null), 0)::text as discount
     from cart_line_item i where i.cart_id = ? and i.deleted_at is null and i.quantity > 0 order by i.created_at, i.id`,
    [cartId],
  )
  const discounts = roundTogether(rows.map(({ discount }) => discount))
  return rows.map(({ price, discount: _, ...row }, index) => {
    const gross = fromMedusaAmount(price) * row.quantity
    return {
      ...row,
      gross_paise: gross,
      discount_paise: Math.min(discounts[index] as number, gross),
    }
  })
}

/** Products in the coupon's categories or anything below them. Null = the coupon is for every piece. */
async function productsFor(
  sql: Sql,
  coupon: Coupon,
  productIds: string[],
): Promise<Set<string> | null> {
  if (coupon.category_ids.length === 0) return null
  const rows = await sql<{ product_id: string }>(
    `with recursive wanted as (
       select id from product_category where id = any(?) and deleted_at is null
       union select c.id from product_category c join wanted w on c.parent_category_id = w.id
         where c.deleted_at is null)
     select distinct product_id from product_category_product
     where product_id = any(?) and product_category_id in (select id from wanted)`,
    [coupon.category_ids, productIds],
  )
  return new Set(rows.map(({ product_id }) => product_id))
}

/** The ids of the lines a coupon is for */
export async function linesFor(sql: Sql, coupon: Coupon, lines: Line[]): Promise<Set<string>> {
  const products = await productsFor(
    sql,
    coupon,
    lines.flatMap(({ product_id }) => (product_id ? [product_id] : [])),
  )
  const fits = lines.filter(
    (l) => l.discountable && (!products || products.has(l.product_id ?? "")),
  )
  return new Set(fits.map(({ id }) => id))
}

export type Buyer = {
  customer_id: string | null
  email: string | null
  /** Of the delivery address. Without it nobody can order. */
  phone: string | null
  phones: string[]
}

export async function buyerOf(sql: Sql, cartId: string): Promise<Buyer> {
  const [row] = await sql<Omit<Buyer, "phones"> & { account_phone: string | null }>(
    `select c.customer_id, c.email, a.phone, u.phone as account_phone from cart c
     left join cart_address a on a.id = c.shipping_address_id
     left join customer u on u.id = c.customer_id and u.has_account where c.id = ?`,
    [cartId],
  )
  if (!row) return { customer_id: null, email: null, phone: null, phones: [] }
  const { account_phone, ...buyer } = row
  return { ...buyer, phones: [row.phone, account_phone].flatMap((p) => (p ? [p] : [])) }
}

/**
 * Who uses a coupon, one row or more per cart: while it is held for a payment, and for good once it is an order that wasn't cancelled (found
 * through its cart or, once that is deleted, by its own id). And whoever can still pay with it in an open window, also if the coupon was
 * taken off the cart since (docs/adr/0032), or has paid with it and is getting the order right now (docs/adr/0033).
 */
const USES = `(
  select h.promotion_id, h.cart_id, h.customer_id, h.phone_hash, o.id as order_id from cart_coupon h
    left join order_cart l on l.cart_id = h.cart_id and l.deleted_at is null
    left join "order" o on o.id = coalesce(h.order_id, l.order_id)
    where case when o.id is null then coalesce(h.held_until > now(), false) else o.status <> 'canceled' end
  union all
  select a.snapshot->>'coupon_id', k.cart_id, k.customer_id, k.phone_hash, null from checkout_hold k
    join checkout_attempt a on a.hold_id = k.id
    where a.snapshot->>'coupon_id' is not null and (k.status in ('opening', 'active', 'confirming')
      or (k.status = 'closed' and k.expires_at > now())
      or exists (select 1 from gateway_payment p join checkout_hold n on n.id = p.hold_id
        where p.attempt_id = a.id and p.outcome = 'accepted' and n.status <> 'converted')))`

type Uses = { uses: number; own: number; first: number }

/** In other carts than this one: by everybody, by this person, and first-order coupons this person is paying with right now */
export async function usesOf(
  sql: Sql,
  cartId: string,
  promotionId: string,
  buyer: Pick<Buyer, "customer_id" | "phones">,
): Promise<Uses> {
  const [found] = await sql<Uses>(
    `select count(distinct cart_id) filter (where promotion_id = ?)::int as uses,
            count(distinct cart_id) filter (where promotion_id = ? and mine)::int as own,
            count(distinct cart_id) filter (where order_id is null and mine and first_order_only)::int as first
     from (select u.*, (u.customer_id = ? or u.phone_hash = any(?)) as mine, t.first_order_only
           from ${USES} u join coupon_terms t on t.promotion_id = u.promotion_id
           where u.cart_id <> ? and (u.promotion_id = ? or t.first_order_only)) h`,
    [promotionId, promotionId, buyer.customer_id, buyer.phones.map(phoneHash), cartId, promotionId],
  )
  return found ?? { uses: 0, own: 0, first: 0 }
}

/** By account, by phone number and by email: a guest is the same person as before */
export async function orderedBefore(
  sql: Sql,
  { customer_id, email, phones }: Pick<Buyer, "customer_id" | "email" | "phones">,
): Promise<boolean> {
  const orders = await sql(
    `select 1 from "order" o left join order_address a on a.id = o.shipping_address_id
     where o.status <> 'canceled' and o.deleted_at is null
       and (o.customer_id = ? or lower(o.email) = lower(?) or a.phone = any(?)) limit 1`,
    [customer_id, email, phones],
  )
  return orders.length > 0
}

/** Answers for one coupon. What is the same for all coupons is read once by `cartFacts`. */
export async function couponFacts(
  sql: Sql,
  cartId: string,
  coupon: Coupon,
  { lines, buyer, ...cart }: CartFacts,
): Promise<CouponFacts> {
  const [fits, { uses, own, first }] = await Promise.all([
    linesFor(sql, coupon, lines),
    usesOf(sql, cartId, coupon.promotion_id, buyer),
  ])
  return {
    pieces_paise: cart.pieces_paise,
    delivery_is_free: cart.delivery_is_free,
    ordered_before: cart.ordered_before || first > 0,
    payment: cart.payment,
    now: cart.now,
    matching_pieces: lines.filter(({ id }) => fits.has(id)).reduce((n, l) => n + l.quantity, 0),
    uses,
    own_uses: own,
  }
}

export type CartFacts = {
  lines: Line[]
  buyer: Buyer
  pieces_paise: Paise
  delivery_is_free: boolean
  ordered_before: boolean
  payment: CouponFacts["payment"]
  now: Date
}

export async function cartFacts(
  sql: Sql,
  cartId: string,
  payment: CouponFacts["payment"],
): Promise<CartFacts> {
  const [lines, buyer, shipping] = await Promise.all([
    cartLines(sql, cartId),
    buyerOf(sql, cartId),
    readSetting(sql, "shipping"),
  ])
  const pieces_paise = lines.reduce((sum, { gross_paise }) => sum + gross_paise, 0)
  return {
    lines,
    buyer,
    pieces_paise,
    delivery_is_free: freeShipping(pieces_paise, shipping).unlocked,
    ordered_before: await orderedBefore(sql, buyer),
    payment,
    now: new Date(),
  }
}

/** How often each coupon was used, for staff: orders, and carts that are paying right now */
export async function couponUses(
  sql: Sql,
): Promise<Map<string, { orders: number; paying: number }>> {
  const rows = await sql<{ promotion_id: string; orders: number; paying: number }>(
    `select promotion_id, count(distinct order_id)::int as orders,
       count(distinct cart_id) filter (where order_id is null)::int as paying
     from ${USES} u group by promotion_id`,
  )
  return new Map(rows.map(({ promotion_id, ...counts }) => [promotion_id, counts]))
}
