import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  addShippingMethodToCartWorkflow,
  completeCartWorkflow,
  createCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../../src/lib/db"

/** What tests need to buy something: Medusa's test payment and one delivery option (rupees). Fake, tests only. */
export async function openCheckout(container: MedusaContainer, shippingFee = 0) {
  const sql = sqlFrom(container)
  const [region] = await sql<{ id: string }>("select id from region where deleted_at is null")
  const regionId = region?.id as string
  await updateRegionsWorkflow(container).run({
    input: { selector: { id: regionId }, update: { payment_providers: ["pp_system_default"] } },
  })
  const [location] = await sql<{ id: string }>("select id from stock_location limit 1")
  const [provider] = await sql<{ id: string }>(
    "select id from fulfillment_provider where id = 'manual_manual'",
  )
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const set = await fulfillment.createFulfillmentSets({
    name: "Test delivery",
    type: "shipping",
    service_zones: [{ name: "Test zone", geo_zones: [{ type: "country", country_code: "in" }] }],
  })
  await container.resolve("link").create({
    [Modules.STOCK_LOCATION]: { stock_location_id: location?.id as string },
    [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
  })
  let [profile] = await sql<{ id: string }>(
    "select id from shipping_profile where deleted_at is null",
  )
  if (!profile) {
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: "Test", type: "default" }] },
    })
    profile = result[0] as { id: string }
  }
  const { result: options } = await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: "Test delivery",
        price_type: "flat",
        service_zone_id: set.service_zones[0]?.id as string,
        shipping_profile_id: profile.id,
        provider_id: provider?.id as string,
        type: { label: "Test", description: "Test", code: "test" },
        prices: [{ currency_code: "inr", amount: shippingFee }],
        rules: [],
      },
    ],
  })
  return { regionId, optionId: options[0]?.id as string }
}

export type Checkout = Awaited<ReturnType<typeof openCheckout>> & {
  variantId: string
  channelId: string
}
export type Buyer = { email?: string; customer_id?: string; address: Record<string, string> }

/** A cart with one piece, address, delivery and payment: everything except buying. */
export async function fullCart(container: MedusaContainer, shop: Checkout, buyer: Buyer) {
  const { address, ...who } = buyer
  const { result: cart } = await createCartWorkflow(container).run({
    input: {
      region_id: shop.regionId,
      sales_channel_id: shop.channelId,
      items: [{ variant_id: shop.variantId, quantity: 1 }],
      shipping_address: address,
      billing_address: address,
      ...who,
    },
  })
  await addShippingMethodToCartWorkflow(container).run({
    input: { cart_id: cart.id, options: [{ id: shop.optionId }] },
  })
  await createPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: cart.id } })
  const [link] = await sqlFrom(container)<{ id: string }>(
    "select payment_collection_id as id from cart_payment_collection where cart_id = ?",
    [cart.id],
  )
  const collectionId = link?.id as string
  const { result: session } = await createPaymentSessionsWorkflow(container).run({
    // With the customer, as the real route does: Medusa then copies their details into its payment tables
    input: {
      payment_collection_id: collectionId,
      provider_id: "pp_system_default",
      ...(buyer.customer_id ? { customer_id: buyer.customer_id } : {}),
    },
  })
  const [row] = await sqlFrom(container)<{ address: string; item: string }>(
    `select c.shipping_address_id as address, i.id as item from cart c
     join cart_line_item i on i.cart_id = c.id where c.id = ?`,
    [cart.id],
  )
  return {
    cartId: cart.id,
    collectionId,
    sessionId: session.id,
    addressId: row?.address as string,
    itemId: row?.item as string,
  }
}

export async function buy(container: MedusaContainer, shop: Checkout, buyer: Buyer) {
  const { cartId } = await fullCart(container, shop, buyer)
  const { result } = await completeCartWorkflow(container).run({ input: { id: cartId } })
  const [order] = await sqlFrom(container)<{ display_id: number }>(
    `select display_id from "order" where id = ?`,
    [result.id],
  )
  return { cartId, orderId: result.id, number: String(order?.display_id) }
}
