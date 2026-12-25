import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { addShippingMethodToCartWorkflow, createCartWorkflow } from "@medusajs/medusa/core-flows"

import { refreshProducts } from "../../src/catalogue/indexer"
import { sqlFrom } from "../../src/lib/db"
import type { AttemptBuyer, Snapshot } from "../../src/checkout/snapshot"
import type { Checkout } from "./orders"

/** A hold without pieces, for tests about attempts and payments only */
export async function plainHold(container: MedusaContainer, id: string, cartId: string) {
  await sqlFrom(container)(
    `insert into checkout_hold (id, cart_id, order_id, status, expires_at) values (?, ?, ?, 'active', now() + interval '15 minutes')
     on conflict do nothing`,
    [id, cartId, `order_of_${id}`],
  )
}
export const NO_SNAPSHOT = { lines: [] } as unknown as Snapshot
export const NO_BUYER: AttemptBuyer = {
  email: null,
  customer_id: null,
  shipping_address: null,
  billing_address: null,
  gift_message: null,
}

/** A cart that is ready to be paid: address and standard delivery chosen */
export async function payableCart(
  container: MedusaContainer,
  shop: Checkout,
  items: [variantId: string, quantity: number][],
  address: object,
  who: { customer_id?: string; email?: string } = { email: "buyer@example.com" },
): Promise<string> {
  const { result: cart } = await createCartWorkflow(container).run({
    input: {
      region_id: shop.regionId,
      sales_channel_id: shop.channelId,
      items: items.map(([variant_id, quantity]) => ({ variant_id, quantity })),
      shipping_address: address,
      billing_address: address,
      ...who,
    },
  })
  const [option] = await sqlFrom(container)<{ id: string }>(
    "select id from shipping_option where name = 'Standard delivery' and deleted_at is null",
  )
  await addShippingMethodToCartWorkflow(container).run({
    input: { cart_id: cart.id, options: [{ id: option?.id as string }] },
  })
  return cart.id
}

/** What the database says about one piece: pieces in the shop, what is promised, and Medusa's own counter */
export async function stockOf(container: MedusaContainer, variantId: string) {
  const [row] = await sqlFrom(container)<{
    item: string
    location: string
    stocked: number
    counter: number
    promised: number
  }>(
    `select l.inventory_item_id as item, l.location_id as location, l.stocked_quantity::int as stocked, l.reserved_quantity::int as counter,
       coalesce((select sum(r.quantity) from reservation_item r where r.inventory_item_id = l.inventory_item_id
         and r.location_id = l.location_id and r.deleted_at is null), 0)::int as promised
     from product_variant_inventory_item v join inventory_level l on l.inventory_item_id = v.inventory_item_id
     where v.variant_id = ? and v.deleted_at is null`,
    [variantId],
  )
  if (!row) throw new Error("No stock row")
  return row
}
export async function setStock(container: MedusaContainer, variantId: string, quantity: number) {
  const { item, location } = await stockOf(container, variantId)
  await container.resolve(Modules.INVENTORY).updateInventoryLevels({
    inventory_item_id: item,
    location_id: location,
    stocked_quantity: quantity,
  })
}

/** The reserve of a bestseller (decision 18). In the product's own details: the shop's index is made from them, also in the background. */
export async function keepForCounter(
  container: MedusaContainer,
  variantId: string,
  pieces: number,
) {
  const [variant] = await sqlFrom(container)<{ product_id: string }>(
    `update jewellery_product_details d set stock_buffer = ? from product_variant v
     where v.id = ? and d.product_id = v.product_id returning d.product_id`,
    [pieces, variantId],
  )
  await refreshProducts(container, [variant?.product_id as string])
}
