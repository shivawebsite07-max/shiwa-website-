/** Gift wrap with a message card: a paid extra that the customer adds (Task 5.6; CT-08). One per order. */
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertOpen } from "../offers/cart-coupon"
import { readSetting } from "../settings"

export const CARD_LENGTH = 200

export const giftWrapSchema = z
  .object({
    message: z
      .string()
      .trim()
      .max(CARD_LENGTH, `may have at most ${CARD_LENGTH} characters`)
      // Line breaks are fine, other control characters can't be printed
      .regex(/^[^\p{Cc}]*(?:\r?\n[^\p{Cc}]*)*$/u, "has characters that can't be printed")
      .nullable()
      .default(null),
  })
  .strict()

export type GiftWrap = { message: string | null }

export async function giftWrapOf(sql: Sql, cartId: string): Promise<GiftWrap | null> {
  const [found] = await sql<GiftWrap>("select message from cart_gift_wrap where cart_id = ?", [
    cartId,
  ])
  return found ?? null
}

export async function addGiftWrap(sql: Sql, cartId: string, message: string | null) {
  await assertOpen(sql, cartId)
  const { gift_wrap_price_paise } = await readSetting(sql, "gift_wrap")
  if (gift_wrap_price_paise === 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Gift wrap isn't available right now.")
  }
  await sql(
    `insert into cart_gift_wrap (id, cart_id, message) values (?, ?, ?)
     on conflict (cart_id) where deleted_at is null do update set message = excluded.message, updated_at = now()`,
    [letterId("gwrap"), cartId, message || null],
  )
}

export async function removeGiftWrap(sql: Sql, cartId: string): Promise<void> {
  await assertOpen(sql, cartId)
  await sql("delete from cart_gift_wrap where cart_id = ?", [cartId])
}

/** Message cards and shown prices of carts that were never ordered */
export async function forgetOldCartExtras(sql: Sql): Promise<number> {
  const old = (table: string) =>
    `delete from ${table} x where x.updated_at < now() - interval '30 days'
       and not exists (select 1 from order_cart l where l.cart_id = x.cart_id) returning 1`
  const gone = await sql(
    `with g as (${old("cart_gift_wrap")}), p as (${old("cart_shown_price")})
     select 1 from g union all select 1 from p`,
  )
  return gone.length
}

/** Forgets a person (AC-05): what they wrote on cards. Call it before the carts are deleted. */
export async function forgetGiftWraps(
  sql: Sql,
  who: { customerIds?: string[]; orderIds?: string[] },
): Promise<void> {
  await sql(
    `delete from cart_gift_wrap where cart_id in (
       select id from cart where customer_id = any(?)
       union select cart_id from order_cart where order_id = any(?))`,
    [who.customerIds ?? [], who.orderIds ?? []],
  )
}
