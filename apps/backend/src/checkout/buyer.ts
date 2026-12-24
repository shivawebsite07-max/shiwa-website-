/** Who buys and where it goes, as the cart has it now (Task 6.4; ADR 0027). Personal data: it only goes into `checkout_attempt.buyer`. */
import { keyedHash } from "../auth/keyed-hash"
import type { Sql } from "../lib/db"

export type BuyerAddress = {
  first_name: string | null
  last_name: string | null
  company: string | null
  address_1: string | null
  address_2: string | null
  city: string | null
  province: string | null
  postal_code: string | null
  country_code: string | null
  phone: string | null
  metadata: Record<string, unknown> | null
}
export type Buyer = {
  email: string | null
  customer_id: string | null
  shipping_address: BuyerAddress | null
  billing_address: BuyerAddress | null
}

const address = (alias: string) =>
  `case when ${alias}.id is not null then json_build_object('first_name', ${alias}.first_name, 'last_name', ${alias}.last_name,
     'company', ${alias}.company, 'address_1', ${alias}.address_1, 'address_2', ${alias}.address_2, 'city', ${alias}.city,
     'province', ${alias}.province, 'postal_code', ${alias}.postal_code, 'country_code', ${alias}.country_code, 'phone', ${alias}.phone,
     'metadata', ${alias}.metadata) end`

export async function buyerOfCart(sql: Sql, cartId: string): Promise<Buyer | null> {
  const [buyer] = await sql<Buyer>(
    `select c.email, c.customer_id, ${address("s")} as shipping_address, ${address("b")} as billing_address
     from cart c left join cart_address s on s.id = c.shipping_address_id and s.deleted_at is null
     left join cart_address b on b.id = c.billing_address_id and b.deleted_at is null where c.id = ?`,
    [cartId],
  )
  return buyer ?? null
}

/** Changes with the addresses. Keyed, because the browser sees it as part of the `version`. */
export const placesHash = (buyer: Buyer | null): string => {
  const parts = (place: BuyerAddress | null | undefined) =>
    place ? [Object.values({ ...place, metadata: null }), sorted(place.metadata)] : null
  return keyedHash(
    "total-address",
    JSON.stringify([parts(buyer?.shipping_address), parts(buyer?.billing_address)]),
  )
}
const sorted = (value: Record<string, unknown> | null) =>
  Object.entries(value ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))

/** An order needs a complete delivery address (later.md, Task 6.4). The parts were checked when it was saved (ADR 0016). */
export const hasAddress = (buyer: Buyer | null): boolean => {
  const place = buyer?.shipping_address
  return Boolean(place?.first_name && place.address_1 && place.postal_code && place.phone)
}
