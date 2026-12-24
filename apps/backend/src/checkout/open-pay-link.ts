/**
 * Opens the link of a "complete your payment" message (Task 6.5; CO-10). The visitor gets a new cart with the same pieces, address and
 * choices. Never the old one: whoever sends such a link to somebody else knows that cart, and could read what is typed into it.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { addShippingMethodToCartWorkflow, createCartWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../lib/db"
import { scrubText } from "../lib/scrub"
import { chooseCoupon } from "../offers/cart-coupon"
import { buyerOfCart } from "./buyer"
import { addGiftWrap, giftWrapOf } from "./gift-wrap"
import { cartOfPayLink } from "./pay-reminder"

/** `have`: the cart this browser uses already. `login`: the cart of an account, which only opens for its owner. */
export async function openPayLink(
  container: MedusaContainer,
  { token, have, customerId }: { token: string; have: string | null; customerId: string | null },
): Promise<{ cartId: string } | "unknown" | "login"> {
  const cartId = cartOfPayLink(token)
  if (!cartId) return "unknown"
  const sql = sqlFrom(container)
  const [cart] = await sql<{
    region_id: string
    sales_channel_id: string
    email: string | null
    metadata: Record<string, unknown> | null
    owner: string | null
    options: string[] | null
  }>(
    `select c.region_id, c.sales_channel_id, c.email, c.metadata, case when u.has_account then u.id end as owner,
       (select array_agg(m.shipping_option_id) from cart_shipping_method m
         where m.cart_id = c.id and m.deleted_at is null and m.shipping_option_id is not null) as options
     from cart c left join customer u on u.id = c.customer_id where c.id = ? and c.completed_at is null and c.deleted_at is null`,
    [cartId],
  )
  if (!cart) return "unknown"
  if (cart.owner) return cart.owner === customerId ? { cartId } : "login"
  if (have === cartId) return { cartId }

  const items = await sql<{ variant_id: string; quantity: number }>(
    `select variant_id, quantity::int from cart_line_item where cart_id = ? and deleted_at is null and variant_id is not null
     order by created_at, id`,
    [cartId],
  )
  const buyer = await buyerOfCart(sql, cartId)
  const place = (address: NonNullable<typeof buyer>["shipping_address"] | undefined) => {
    if (!address) return undefined
    const kept = Object.entries(address).filter(([, value]) => value !== null)
    return Object.fromEntries(kept)
  }
  const { result } = await createCartWorkflow(container).run({
    input: {
      region_id: cart.region_id,
      sales_channel_id: cart.sales_channel_id,
      ...(cart.email ? { email: cart.email } : {}),
      ...(cart.metadata ? { metadata: cart.metadata } : {}),
      items,
      shipping_address: place(buyer?.shipping_address),
      billing_address: place(buyer?.billing_address),
    } as never,
  })
  // What no longer fits is left out: the customer sees the total before paying in any case
  const tryTo = (work: Promise<unknown>) =>
    work.catch((error: unknown) => {
      container
        .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
        .warn(`A reminder's cart was opened without one of its extras: ${scrubText(String(error))}`)
    })
  const [option] = cart.options ?? []
  if (option) {
    await tryTo(
      addShippingMethodToCartWorkflow(container).run({
        input: { cart_id: result.id, options: [{ id: option }] },
      }),
    )
  }
  const [coupon] = await sql<{ code: string }>(
    "select p.code from cart_coupon c join promotion p on p.id = c.promotion_id where c.cart_id = ?",
    [cartId],
  )
  if (coupon) await tryTo(chooseCoupon(container, result.id, coupon.code))
  const card = await giftWrapOf(sql, cartId)
  if (card) await tryTo(addGiftWrap(sql, result.id, card.message))
  return { cartId: result.id }
}
