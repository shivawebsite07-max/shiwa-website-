/** Brings the cart along when a visitor logs in (Task 4.2). */
import type { ICartModuleService, Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { addToCartWorkflow, transferCartCustomerWorkflow } from "@medusajs/medusa/core-flows"

import { sqlFrom } from "../lib/db"
import { errorNote } from "../lib/error-note"

type OpenCart = { id: string; being_paid: boolean }

/** The customer's newest cart that can still be bought, other than the one in this browser */
async function earlierCart(container: MedusaContainer, customerId: string, except: string | null) {
  const [cart] = await sqlFrom(container)<OpenCart>(
    // Payments aren't linked to Medusa's cart (ADR 0024). The hold on the pieces says it
    `select c.id, exists (select 1 from checkout_hold h
        where h.cart_id = c.id and h.status in ('opening', 'active', 'confirming')) as being_paid
     from cart c where c.customer_id = ? and c.completed_at is null and c.deleted_at is null
       and c.id <> ? and c.metadata->>'merged_into' is null
       and exists (select 1 from cart_line_item i where i.cart_id = c.id and i.deleted_at is null)
     order by c.updated_at desc limit 1`,
    [customerId, except ?? ""],
  )
  return cart
}

/**
 * Gives the visitor's cart to the customer and adds what was in their earlier cart, e.g. from another phone. For
 * the same piece in both, the higher number counts. Returns the cart to go on with. A cart problem never stops the
 * login.
 */
export async function bringCart(
  container: MedusaContainer,
  customerId: string,
  cartId: string | null,
): Promise<string | null> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  try {
    const mine = cartId ? await takeGuestCart(container, customerId, cartId) : null
    const earlier = await earlierCart(container, customerId, mine)
    if (!mine) return earlier?.id ?? null
    // A cart that is being paid for on another device stays as it is
    if (earlier && !earlier.being_paid) await copyItems(container, earlier.id, mine)
    return mine
  } catch (error) {
    logger.error(`The cart could not be brought along at login: ${errorNote(error)}`)
    return null
  }
}

/** Null when the cart is unknown, already bought, or belongs to another account. */
async function takeGuestCart(container: MedusaContainer, customerId: string, cartId: string) {
  const [cart] = await sqlFrom(container)<{
    customer_id: string | null
    has_account: boolean | null
  }>(
    `select c.customer_id, u.has_account from cart c left join customer u on u.id = c.customer_id
     where c.id = ? and c.completed_at is null and c.deleted_at is null`,
    [cartId],
  )
  if (!cart) return null
  if (cart.customer_id === customerId) return cartId
  if (cart.has_account) {
    container
      .resolve<Logger>(ContainerRegistrationKeys.LOGGER)
      .warn(`Security: customer ${customerId} sent another account's cart at login`)
    return null
  }
  await transferCartCustomerWorkflow(container).run({
    input: { id: cartId, customer_id: customerId },
  })
  return cartId
}

async function copyItems(container: MedusaContainer, from: string, to: string): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const carts = container.resolve<ICartModuleService>(Modules.CART)
  const items = async (id: string) => {
    const amounts = new Map<string, number>()
    for (const { variant_id, quantity } of await carts.listLineItems({ cart_id: id })) {
      if (variant_id) amounts.set(variant_id, (amounts.get(variant_id) ?? 0) + Number(quantity))
    }
    return amounts
  }
  const [old, current] = [await items(from), await items(to)]
  for (const [variant_id, wanted] of old) {
    const quantity = wanted - (current.get(variant_id) ?? 0)
    if (quantity <= 0) continue
    try {
      // One by one: a piece that is sold out by now must not keep the others back
      await addToCartWorkflow(container).run({
        input: { cart_id: to, items: [{ variant_id, quantity }] },
      })
    } catch (error) {
      logger.info(`A piece from an earlier cart was not added at login: ${errorNote(error)}`)
    }
  }
  await carts.updateCarts(from, { metadata: { merged_into: to } })
}
