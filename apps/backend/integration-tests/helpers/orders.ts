import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  addShippingMethodToCartWorkflow,
  createCartWorkflow,
  createOrderFulfillmentWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { startPayment } from "../../src/checkout/start-payment"
import { computeCheckoutTotals } from "../../src/checkout/totals"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { letterId } from "../../src/lib/letter-id"
import type { OrderStatus } from "../../src/orders/moves"
import { OrderOpsService } from "../../src/orders/order-ops"
import { newIp } from "./login"
import { razorpayNow } from "./razorpay"

/** What tests need to buy something: one delivery option (rupees), and Medusa's test payment. Fake, tests only. */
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

/** A cart with one piece, address and delivery: everything except paying. */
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
  const [row] = await sqlFrom(container)<{ address: string; item: string }>(
    `select c.shipping_address_id as address, i.id as item from cart c
     join cart_line_item i on i.cart_id = c.id where c.id = ?`,
    [cart.id],
  )
  return { cartId: cart.id, addressId: row?.address as string, itemId: row?.item as string }
}

/** Taps Pay and pays, as the shop does it, with the fake Razorpay. */
export async function payFor(container: MedusaContainer, cartId: string, ip = newIp()) {
  const razorpay = razorpayNow()
  const totals = await computeCheckoutTotals(container, cartId, { paymentMethod: "online", ip })
  const seen = totals?.version ?? ""
  const started = await startPayment(container, cartId, { method: "online", seen, ip })
  const payment = razorpay.pay(started?.razorpay?.order_id ?? "")
  const result = await confirmOrderFromPayment(container, payment.id, "webhook")
  if (result !== "confirmed" || !started) throw new Error(`The payment was ${result}`)
  return { orderId: started.hold.orderId, paymentId: payment.id }
}

export async function buy(container: MedusaContainer, shop: Checkout, buyer: Buyer) {
  const { cartId } = await fullCart(container, shop, buyer)
  const { orderId } = await payFor(container, cartId)
  const [order] = await sqlFrom(container)<{ display_id: number }>(
    `select display_id from "order" where id = ?`,
    [orderId],
  )
  return { cartId, orderId, number: String(order?.display_id) }
}

/** Packs, sends and delivers an order as staff and courier do: Medusa's parcel, and our own status. */
export async function deliver(container: MedusaContainer, orderId: string) {
  const sql = sqlFrom(container)
  const items = await sql<{ id: string; quantity: number }>(
    "select item_id as id, quantity::int from order_item where order_id = ?",
    [orderId],
  )
  const [place] = await sql<{ id: string }>("select id from stock_location limit 1")
  const { result } = await createOrderFulfillmentWorkflow(container).run({
    input: { order_id: orderId, location_id: place?.id as string, items },
  })
  await markOrderFulfillmentAsDeliveredWorkflow(container).run({
    input: { orderId, fulfillmentId: result.id },
  })
  await moveTo(container, orderId, ["packed", "shipped", "out_for_delivery", "delivered"])
}

/** The packing record that an order needs before it is packed (Task 7.4), without its photos. Every piece weighs 50 g. */
export async function notePacking(container: MedusaContainer, orderId: string): Promise<void> {
  await inTransaction(container, async (sql) => {
    const [order] = await sql<{ status: string; done: boolean; lines: Line[] | null }>(
      `select s.status, exists (select 1 from packing_record p where p.order_id = s.order_id) as done, a.snapshot->'lines' as lines
       from order_ops s left join checkout_attempt a on a.id = s.attempt_id where s.order_id = ? for update of s`,
      [orderId],
    )
    if (!order || order.done || !["paid", "cod_confirmed"].includes(order.status)) return
    const lines = order.lines ?? [{ order_line_id: letterId("line"), quantity: 1 }]
    const pieces = lines.flatMap(({ order_line_id: id, quantity }) => Array(quantity).fill(id))
    await sql(
      "insert into packing_record (id, order_id, pieces, packed_by, packed_at) values (?, ?, ?, 'test', now())",
      [letterId("pack"), orderId, pieces.length],
    )
    for (const id of pieces) {
      const tag = letterId("t").slice(-12).toUpperCase()
      await sql(
        "insert into packed_piece (id, order_id, order_line_id, tag_number, weight_dg) values (?, ?, ?, ?, 500)",
        [letterId("ppiece"), orderId, id, tag],
      )
    }
  })
}
type Line = { order_line_id: string; quantity: number }

export async function moveTo(
  container: MedusaContainer,
  orderId: string,
  steps: readonly OrderStatus[],
) {
  for (const status of steps) {
    if (status === "packed") await notePacking(container, orderId)
    await inTransaction(container, (sql) =>
      OrderOpsService.transition(sql, orderId, status, { actor: { type: "user", id: "test" } }),
    )
  }
}
