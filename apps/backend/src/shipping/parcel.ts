/** What is in a parcel, from the database (Task 5.3, docs/adr/0020). */
import { sellable } from "../catalogue/listing"
import type { Sql } from "../lib/db"
import { fromMedusaAmount, roundMedusaAmount } from "../lib/money"
import { readSetting } from "../settings"
import { deliveryOptions, freeShipping, type DeliveryOption, type FreeShipping } from "./options"
import type { Parcel } from "./options"
import { serviceabilityFrom } from "./serviceability"

/** Medusa's name for our provider: <identifier>_<id in medusa-config.ts> */
export const DELIVERY_PROVIDER_ID = "shop_delivery"

type Piece = { ready: boolean; lead_days: number; weight_g: number }

/** Live stock and lead time per size, or null for something that isn't in the shop. */
export async function findPieces(
  sql: Sql,
  salesChannelIds: string[],
  wanted: ReadonlyMap<string, number>,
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
                select sum(l.stocked_quantity - l.reserved_quantity) from inventory_level l
                where l.inventory_item_id = v.inventory_item_id and l.deleted_at is null and l.location_id in (
                  select stock_location_id from sales_channel_stock_location
                  where sales_channel_id = any(?) and deleted_at is null)), 0), 0)::int else 100000 end as real_units
       from catalogue_variant v join catalogue_product c on c.product_id = v.product_id
       left join jewellery_product_details pd on pd.product_id = v.product_id and pd.deleted_at is null
       left join jewellery_variant_details vd on vd.variant_id = v.variant_id and vd.deleted_at is null
       where v.variant_id = any(?) and c.sales_channel_ids && ?::text[]) s`,
    [salesChannelIds, [...wanted.keys()], salesChannelIds],
  )
  return new Map(
    rows.map((row) => {
      const quantity = wanted.get(row.variant_id) ?? 1
      const ready = row.can_sell >= quantity
      return [
        row.variant_id,
        {
          ready,
          lead_days: ready ? 0 : (row.made_to_order_days ?? 0),
          weight_g: Math.ceil(((row.weight_dg ?? 0) * quantity) / 10),
        },
      ]
    }),
  )
}

type CartParcel = Parcel & { weight_g: number; pincode: string | null; empty: boolean }

export async function cartParcel(sql: Sql, cartId: string): Promise<CartParcel | null> {
  const [[cart], lines] = await Promise.all([
    sql<{ channel: string | null; pincode: string | null }>(
      `select c.sales_channel_id as channel, a.postal_code as pincode
       from cart c left join cart_address a on a.id = c.shipping_address_id where c.id = ?`,
      [cartId],
    ),
    sql<{ variant_id: string | null; quantity: number; price: string; discount: string }>(
      `select i.variant_id, i.quantity::float8 as quantity, i.unit_price::text as price,
              coalesce((select sum(a.amount) from cart_line_item_adjustment a
                        where a.item_id = i.id and a.deleted_at is null), 0)::text as discount
       from cart_line_item i where i.cart_id = ? and i.deleted_at is null`,
      [cartId],
    ),
  ])
  if (!cart) return null
  const wanted = new Map<string, number>()
  let subtotal = 0
  for (const line of lines) {
    const gross = fromMedusaAmount(line.price) * line.quantity
    // A percentage can end in a part of a paisa
    subtotal += Math.max(gross - roundMedusaAmount(line.discount), 0)
    const key = line.variant_id ?? ""
    wanted.set(key, (wanted.get(key) ?? 0) + line.quantity)
  }
  const pieces = await findPieces(sql, cart.channel ? [cart.channel] : [], wanted)
  const found = [...pieces.values()]
  return {
    subtotal_paise: subtotal,
    empty: lines.length === 0,
    // Something we don't know is never promised for today
    ready: lines.length > 0 && pieces.size === wanted.size && found.every((piece) => piece.ready),
    lead_days: Math.max(0, ...found.map((piece) => piece.lead_days)),
    weight_g: found.reduce((sum, piece) => sum + piece.weight_g, 0),
    pincode: cart.pincode,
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
    free_shipping: freeShipping(parcel.subtotal_paise, rules),
  }
}
