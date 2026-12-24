/**
 * "Complete your payment" (Task 6.5; CO-10; ADR 0024, section 6): once, 15 minutes after Pay, and only while every piece can still be had.
 * The link opens the checkout, where stock and total are looked at again. It never shows the id of the cart, which is a guest's key.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { sqlFrom, type Sql } from "../lib/db"
import { requireEnv } from "../lib/env"
import { assertPaise } from "../lib/money"
import { scrubText } from "../lib/scrub"
import { seal, unseal } from "../lib/seal"
import { storefrontUrl } from "../lib/storefront-url"
import { formatIstTime } from "../lib/time"
import { getSetting, onlinePaymentPossible } from "../settings"
import { linesOfHold } from "./holds"
import { lookAtStock } from "./stock"
import { callName, tellCustomer, type Contact } from "./tell"

const PURPOSE = "pay-link"
const linkSchema = z.object({ cart_id: z.string(), until: z.number() })
const secret = () => requireEnv(process.env, "COOKIE_SECRET")

/** After the #, so it reaches no server log on the way */
export const payLink = (cartId: string, until: Date): string =>
  `${storefrontUrl(process.env)}/pay#${seal({ cart_id: cartId, until: until.getTime() }, PURPOSE, secret(), PURPOSE)}`

/** The cart of a link, or null when it is too old or not ours */
export function cartOfPayLink(token: string, now = Date.now()): string | null {
  try {
    const { cart_id, until } = linkSchema.parse(unseal(token, PURPOSE, secret(), PURPOSE))
    return now < until ? cart_id : null
  } catch {
    return null
  }
}

type Due = { id: string; cartId: string; expiresAt: Date }

/** Returns how many reminders went out. */
export async function remindToPay(
  container: MedusaContainer,
  { now = new Date(), stopAt = Date.now() + 10_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const payment = await getSetting(container, "payment")
  const { reservation_minutes, pay_now_reminder_minutes, unpaid_order_close_minutes } = payment
  let sent = 0
  while (Date.now() < stopAt) {
    // Decided once. If we stop right after this, one reminder is missing, which harms nobody
    const [due] = await sql<Due>(
      `update checkout_hold set reminder_at = ?, updated_at = updated_at where id = (
         select id from checkout_hold where status = 'expired' and released_at is not null and reminder_at is null
           and expires_at <= ?::timestamptz - make_interval(mins => ?)
         order by expires_at limit 1 for update skip locked)
       returning id, cart_id as "cartId", expires_at as "expiresAt"`,
      [now, now, pay_now_reminder_minutes - reservation_minutes],
    )
    if (!due) break
    const until = new Date(
      due.expiresAt.getTime() + (unpaid_order_close_minutes - reservation_minutes) * 60_000,
    )
    try {
      if (until > now && (await remind(container, sql, due, until))) sent += 1
    } catch (error) {
      logger.error(`No reminder for hold ${due.id}: ${scrubText(String(error))}`)
    }
  }
  return sent
}

async function remind(
  container: MedusaContainer,
  sql: Sql,
  { id, cartId }: Due,
  until: Date,
): Promise<boolean> {
  const switches = await getSetting(container, "switches")
  if (switches.checkout_paused || !onlinePaymentPossible(switches)) return false
  const [open] = await sql<Contact & { amount: string }>(
    `select a.amount_paise::text as amount, a.buyer->>'email' as email, a.buyer->'shipping_address'->>'phone' as phone,
       a.buyer->'shipping_address'->>'first_name' as name
     from checkout_attempt a join checkout_hold h on h.id = a.hold_id join cart c on c.id = h.cart_id
     where a.hold_id = ? and a.status = 'open' and a.method = 'online' and a.buyer is not null
       and c.completed_at is null and c.deleted_at is null
       -- They have started again, or bought, in another cart
       and not exists (select 1 from checkout_hold n where n.cart_id <> h.cart_id and n.created_at > h.created_at
         and n.status in ('opening', 'active', 'confirming', 'converted')
         and (n.phone_hash = h.phone_hash or n.customer_id = h.customer_id))`,
    [id],
  )
  if (!open) return false
  const wanted = new Map<string, number>()
  for (const { variantId, quantity } of await linesOfHold(sql, id)) {
    wanted.set(variantId, (wanted.get(variantId) ?? 0) + quantity)
  }
  const { short } = await lookAtStock(sql, cartId, wanted)
  if (short.size > 0) return false
  await tellCustomer(container, open, {
    event: "payment.pending",
    template: "payment_pending",
    params: {
      name: callName(open.name),
      amount_paise: assertPaise(Number(open.amount)),
      until: formatIstTime(until),
      link: payLink(cartId, until),
    },
    key: `payment-pending:${id}`,
    expiresAt: until,
  })
  return true
}
