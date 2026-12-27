/**
 * What is left of visitors who never bought (Task 8.3; PRD §19, Q8 in docs/decisions.md; ADR 0042). A cart keeps its pieces, so the shop still sees
 * what people left behind, but nobody can tell any more whose it was. Carts of customers with an account go with the account.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { emptyCustomers, emptyPayments } from "./erase"

export const GUEST_CART_DAYS = 90
const AT_ONCE = 500
/** Enough for 25,000 a night. What is left waits for the next one */
const ROUNDS = 50

type OldCart = { id: string; address_ids: string[] }
const ADDRESSES =
  "array_remove(array[c.shipping_address_id, c.billing_address_id], null) as address_ids"
const NEVER_ORDERED = "not exists (select 1 from order_cart l where l.cart_id = c.id)"
/** A new piece or address doesn't change the cart's own date */
const LAST_USED = `greatest(c.updated_at, (select max(i.updated_at) from cart_line_item i where i.cart_id = c.id),
  (select max(a.updated_at) from cart_address a where a.id in (c.shipping_address_id, c.billing_address_id)))`
const KEPT = `now() - interval '${GUEST_CART_DAYS} days'`

async function deleteAddresses(container: MedusaContainer, carts: OldCart[]): Promise<void> {
  const ids = [...new Set(carts.flatMap(({ address_ids }) => address_ids))]
  if (ids.length > 0) await container.resolve(Modules.CART).deleteAddresses(ids)
}

/** Empties old carts of guests, then the guests that Medusa made for them. Returns how many of both. */
export async function anonymiseGuests(container: MedusaContainer): Promise<number> {
  const sql = sqlFrom(container)
  let count = 0
  for (let round = 0; round < ROUNDS; round += 1) {
    const carts = await sql<OldCart>(
      `select c.id, ${ADDRESSES} from cart c left join customer u on u.id = c.customer_id
       where c.deleted_at is null and not coalesce(u.has_account, false) and ${NEVER_ORDERED} and ${LAST_USED} < ${KEPT}
         and num_nonnulls(c.email, c.customer_id, c.shipping_address_id, c.billing_address_id, c.metadata) > 0
         and not exists (select 1 from checkout_hold h where h.cart_id = c.id and h.status not in ('expired', 'closed'))
       order by c.id limit ${AT_ONCE}`,
    )
    if (carts.length === 0) break
    await deleteAddresses(container, carts)
    const nobody = { email: null, customer_id: null, metadata: null }
    await container
      .resolve(Modules.CART)
      .updateCarts(carts.map(({ id }) => ({ id, ...nobody })) as never)
    count += carts.length
  }
  for (let round = 0; round < ROUNDS; round += 1) {
    const guests = await sql<{ id: string }>(
      // Somebody who agreed to our offers by email, without an account, stays: that needs the address
      `select u.id from customer u where not u.has_account and u.deleted_at is null and num_nonnulls(u.email, u.phone) > 0
         and u.updated_at < ${KEPT} and not exists (select 1 from cart c where c.customer_id = u.id)
         and not exists (select 1 from "order" o where o.customer_id = u.id)
         and not exists (select 1 from (select distinct on (r.purpose) r.action from consent_record r where r.customer_id = u.id
           order by r.purpose, r.position desc) newest where newest.action = 'given')
       order by u.id limit ${AT_ONCE}`,
    )
    if (guests.length === 0) break
    const ids = guests.map(({ id }) => id)
    await emptyPayments(container, ids)
    await emptyCustomers(container, ids)
    count += ids.length
  }
  return count
}

/** Carts that the shop made for a replacement just before it stopped, so that no return knows them (`makeCart()`, ADR 0039). */
export async function removeLostReplacements(container: MedusaContainer): Promise<number> {
  const sql = sqlFrom(container)
  const carts = await sql<OldCart>(
    `select c.id, ${ADDRESSES} from cart c where c.metadata->>'exchange_id' is not null and c.created_at < now() - interval '1 day'
       and ${NEVER_ORDERED} and not exists (select 1 from return_exchange e where e.cart_id = c.id) order by c.id limit ${AT_ONCE}`,
  )
  if (carts.length === 0) return 0
  const ids = carts.map(({ id }) => id)
  await deleteAddresses(container, carts)
  await sql("delete from cart_store_credit where cart_id = any(?)", [ids])
  await container.resolve(Modules.CART).deleteCarts(ids)
  return ids.length
}
