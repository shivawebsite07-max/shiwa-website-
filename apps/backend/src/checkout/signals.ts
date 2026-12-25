/**
 * What the checks of an order need to know about earlier ones (Task 5.4; AD-17, §12, §21). Only keyed hashes of phone
 * numbers, addresses and internet connections, never the values.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { networkOf } from "../auth/codes"
import { keyedHash } from "../auth/keyed-hash"
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { parseIndianMobile } from "../lib/phone"
import { readSetting } from "../settings"
import { coversPincode } from "../settings/pincode-list"

export const phoneHash = (phone: string): string =>
  keyedHash("order-phone", parseIndianMobile(phone) ?? phone.trim())
export const networkHash = (ip: string): string => keyedHash("order-network", networkOf(ip))
/** Capitals, spaces and commas make no difference */
export const addressHash = (...parts: (string | null)[]): string =>
  keyedHash(
    "order-address",
    parts
      .join("")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, ""),
  )

export type Place = {
  phone: string | null
  address_1: string | null
  address_2: string | null
  postal_code: string | null
}

export async function placeOf(sql: Sql, cartId: string): Promise<Place | null> {
  const [place] = await sql<Place>(
    `select a.phone, a.address_1, a.address_2, a.postal_code
     from cart c join cart_address a on a.id = c.shipping_address_id where c.id = ?`,
    [cartId],
  )
  return place ?? null
}

const hashesOf = (place: Place | null, ip: string) => ({
  phone: place?.phone ? phoneHash(place.phone) : null,
  address: place?.address_1
    ? addressHash(place.address_1, place.address_2, place.postal_code)
    : null,
  network: networkHash(ip),
})

/** Noted just before a cart becomes an order, each time: the phone number may have been corrected. It counts only when the order really comes. */
export async function noteOrderSignals(sql: Sql, cartId: string, ip: string): Promise<void> {
  const { phone, address, network } = hashesOf(await placeOf(sql, cartId), ip)
  await sql(
    `insert into order_signal (id, cart_id, phone_hash, address_hash, network_hash) values (?, ?, ?, ?, ?)
     on conflict (cart_id) where deleted_at is null do update
       set phone_hash = excluded.phone_hash, address_hash = excluded.address_hash, network_hash = excluded.network_hash, updated_at = now()`,
    [letterId("osig"), cartId, phone, address, network],
  )
}

/** Other orders of the last 24 hours with the same phone number, address or internet connection */
export async function recentOrders(
  sql: Sql,
  cartId: string,
  place: Place | null,
  ip: string,
): Promise<{ phone: number; address: number; network: number }> {
  const { phone, address, network } = hashesOf(place, ip)
  const [counts] = await sql<{ phone: number; address: number; network: number }>(
    `select count(*) filter (where s.phone_hash = ?)::int as phone,
       count(*) filter (where s.address_hash = ?)::int as address,
       count(*) filter (where s.network_hash = ?)::int as network
     from order_signal s where s.cart_id <> ? and exists (
       select 1 from order_cart l where l.cart_id = s.cart_id and l.deleted_at is null
         and l.created_at > now() - interval '24 hours')`,
    [phone, address, network, cartId],
  )
  return counts ?? { phone: 0, address: 0, network: 0 }
}

/** Remembers for a day that somebody wanted a parcel at a pincode where COD is blocked. */
export async function noteBlockedPincode(sql: Sql, pincode: string, phone: string): Promise<void> {
  const { cod_blocked_pincodes } = await readSetting(sql, "cod")
  if (!coversPincode(cod_blocked_pincodes, pincode)) return
  await sql(
    `insert into blocked_pincode_attempt (id, phone_hash) values (?, ?)
     on conflict (phone_hash) where deleted_at is null do update set updated_at = now()`,
    [letterId("bpin"), phoneHash(phone)],
  )
}

export async function triedBlockedPincode(sql: Sql, phone: string): Promise<boolean> {
  const rows = await sql(
    "select 1 from blocked_pincode_attempt where phone_hash = ? and updated_at > now() - interval '24 hours'",
    [phoneHash(phone)],
  )
  return rows.length > 0
}

/**
 * Notes that the customer refused the parcel of a cash order. The same order counts once. `OrderOpsService` calls it when a cash order
 * gets the status "rto".
 */
export async function recordRefusal(sql: Sql, orderId: string): Promise<void> {
  const [order] = await sql<{ customer_id: string | null; phone: string | null }>(
    `select o.customer_id, a.phone from "order" o
     left join order_address a on a.id = o.shipping_address_id where o.id = ?`,
    [orderId],
  )
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order was not found")
  await sql(
    `insert into cod_refusal (id, order_id, customer_id, phone_hash) values (?, ?, ?, ?)
     on conflict (order_id) where deleted_at is null do nothing`,
    [letterId("cref"), orderId, order.customer_id, order.phone && phoneHash(order.phone)],
  )
}

/** Old hashes and unused PANs. Returns how many rows went. */
export async function forgetOldChecks(sql: Sql): Promise<number> {
  const old = await sql(
    `with s as (delete from order_signal where created_at < now() - interval '2 days' returning 1),
          b as (delete from blocked_pincode_attempt where updated_at < now() - interval '2 days' returning 1),
          t as (delete from tax_identity i where i.updated_at < now() - interval '7 days'
                  and not exists (select 1 from order_cart l where l.cart_id = i.cart_id) returning 1)
     select 1 from s union all select 1 from b union all select 1 from t`,
  )
  return old.length
}

/**
 * Forgets a person (AC-05). A PAN that belongs to an order stays: it is part of the tax records of that sale. Call it
 * before the carts are deleted.
 */
export async function forgetChecksOf(
  sql: Sql,
  customerIds: string[],
  contacts: string[],
): Promise<void> {
  const phones = contacts.filter((contact) => !contact.includes("@")).map(phoneHash)
  const carts = (
    await sql<{ id: string }>("select id from cart where customer_id = any(?)", [customerIds])
  ).map(({ id }) => id)
  await sql(
    `delete from tax_identity i where i.cart_id = any(?)
       and not exists (select 1 from order_cart l where l.cart_id = i.cart_id)`,
    [carts],
  )
  await sql("delete from order_signal where cart_id = any(?) or phone_hash = any(?)", [
    carts,
    phones,
  ])
  await sql("delete from blocked_pincode_attempt where phone_hash = any(?)", [phones])
  for (const table of ["cod_refusal", "cod_block"]) {
    await sql(`delete from ${table} where customer_id = any(?) or phone_hash = any(?)`, [
      customerIds,
      phones,
    ])
  }
}
