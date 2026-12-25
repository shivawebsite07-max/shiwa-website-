/** What is in a parcel, from the database (Task 5.3, docs/adr/0020). */
import { sellable } from "../catalogue/listing"
import type { Sql } from "../lib/db"
import { chosenCoupon, type Chosen } from "../offers/cart-coupon"
import { cartLines, type Line } from "../offers/facts"
import { readSetting } from "../settings"
import { deliveryOptions, freeShipping, type DeliveryOption, type FreeShipping } from "./options"
import type { Parcel } from "./options"
import { serviceabilityFrom } from "./serviceability"

/** Medusa's name for our provider: <identifier>_<id in medusa-config.ts> */
export const DELIVERY_PROVIDER_ID = "shop_delivery"

export type Piece = {
  ready: boolean
  /** Can be bought now: on the shelf after the reserve for the shop counter */
  can_sell: number
  made_to_order: boolean
  lead_days: number
  weight_g: number
}

/**
 * Pieces set aside for the holds of one cart. They are free for that customer: otherwise the last piece would look sold out to the
 * one who is paying for it (Task 6.4).
 */
export const heldByCart = (itemId: string, locationId: string): string =>
  `coalesce((select sum(r.quantity) from checkout_hold h join checkout_hold_line hl on hl.hold_id = h.id
     join reservation_item r on r.line_item_id = hl.order_line_id and r.deleted_at is null
     where h.cart_id = ? and r.inventory_item_id = ${itemId} and r.location_id = ${locationId}), 0)`

/** Live stock and lead time per size, or null for something that isn't in the shop. */
export async function findPieces(
  sql: Sql,
  salesChannelIds: string[],
  wanted: ReadonlyMap<string, number>,
  cartId: string | null = null,
): Promise<Map<string, Piece>> {
  const rows = await sql<{
    variant_id: string
    can_sell: number
    made_to_order_days: number | null
    weight_dg: number | null
  }>(
    `select s.*, (${sellable("s.real_units", "s.stock_buffer")})::int as can_sell from (
       select v.variant_id, c.stock_buffer, c.made_to_order_days, coalesce(vd.weight_dg, pd.weight_dg) as weight_dg,
              case when v.manage_inventory then greatest(coalesce((
                select sum(l.stocked_quantity - l.reserved_quantity + ${heldByCart("l.inventory_item_id", "l.location_id")})
                from inventory_level l
                where l.inventory_item_id = v.inventory_item_id and l.deleted_at is null and l.location_id in (
                  select stock_location_id from sales_channel_stock_location
                  where sales_channel_id = any(?) and deleted_at is null)), 0), 0)::int else 100000 end as real_units
       from catalogue_variant v join catalogue_product c on c.product_id = v.product_id
       left join jewellery_product_details pd on pd.product_id = v.product_id and pd.deleted_at is null
       left join jewellery_variant_details vd on vd.variant_id = v.variant_id and vd.deleted_at is null
       where v.variant_id = any(?) and c.sales_channel_ids && ?::text[]) s`,
    [cartId, salesChannelIds, [...wanted.keys()], salesChannelIds],
  )
  return new Map(
    rows.map((row) => {
      const quantity = wanted.get(row.variant_id) ?? 1
      const ready = row.can_sell >= quantity
      return [
        row.variant_id,
        {
          ready,
          can_sell: row.can_sell,
          made_to_order: row.made_to_order_days !== null,
          lead_days: ready ? 0 : (row.made_to_order_days ?? 0),
          weight_g: Math.ceil(((row.weight_dg ?? 0) * quantity) / 10),
        },
      ]
    }),
  )
}

type CartParcel = Parcel & {
  weight_g: number
  pincode: string | null
  empty: boolean
  /** With the discount of the coupon only if it fits this way of paying */
  lines: Line[]
  coupon: Chosen | null
  /** False while Medusa is still working out the discount of a cart that has just changed. Nothing may be paid then (ADR 0032) */
  settled: boolean
  /** By variant. One that is missing isn't sold any more. */
  pieces: Map<string, Piece>
  /** How many of each variant the cart has */
  wanted: Map<string, number>
}

export async function cartParcel(
  sql: Sql,
  cartId: string,
  payment: Chosen["facts"]["payment"] = null,
): Promise<CartParcel | null> {
  const [[cart], coupon] = await Promise.all([
    sql<{ channel: string | null; pincode: string | null }>(
      `select c.sales_channel_id as channel, a.postal_code as pincode
       from cart c left join cart_address a on a.id = c.shipping_address_id where c.id = ?`,
      [cartId],
    ),
    chosenCoupon(sql, cartId, payment),
  ])
  if (!cart) return null
  const fits = coupon !== null && coupon.problem === null
  // The same lines that the coupon was judged by: read twice, they could differ
  const saved = coupon ? coupon.facts.lines : await cartLines(sql, cartId)
  const lines = saved.map((line) => (fits ? line : { ...line, discount_paise: 0 }))
  const wanted = new Map<string, number>()
  for (const line of lines) {
    const key = line.variant_id ?? ""
    wanted.set(key, (wanted.get(key) ?? 0) + line.quantity)
  }
  const pieces = await findPieces(sql, cart.channel ? [cart.channel] : [], wanted, cartId)
  const found = [...pieces.values()]
  return {
    subtotal_paise: lines.reduce((sum, l) => sum + l.gross_paise - l.discount_paise, 0),
    free_by_coupon: fits && coupon.coupon.kind === "free_shipping",
    empty: lines.length === 0,
    // Something we don't know is never promised for today
    ready: lines.length > 0 && pieces.size === wanted.size && found.every((piece) => piece.ready),
    lead_days: Math.max(0, ...found.map((piece) => piece.lead_days)),
    weight_g: found.reduce((sum, piece) => sum + piece.weight_g, 0),
    pincode: cart.pincode,
    lines,
    coupon,
    // The discount of a coupon that doesn't fit isn't used, whatever it is
    settled: !fits || coupon.settled,
    pieces,
    wanted,
  }
}

export type Delivery = {
  pincode: string | null
  /** null while there is no pincode */
  deliverable: boolean | null
  options: DeliveryOption[]
  free_shipping: FreeShipping
}

export async function deliveryOf(
  sql: Sql,
  parcel: Parcel & { weight_g: number },
  pincode: string | null,
  now = new Date(),
): Promise<Delivery> {
  const rules = await readSetting(sql, "shipping")
  const courier = await serviceabilityFrom(rules).check(pincode ?? "", parcel.weight_g, false)
  return {
    pincode,
    deliverable: pincode === null ? null : courier.deliverable,
    options: deliveryOptions(parcel, pincode, courier, rules, now),
    free_shipping: freeShipping(parcel.subtotal_paise, rules, parcel.free_by_coupon),
  }
}
