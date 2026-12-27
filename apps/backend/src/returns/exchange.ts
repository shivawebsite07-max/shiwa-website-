/**
 * The replacement for a returned piece (Task 7.4; RX-03; the owner's answers of 27 Dec 2026; ADR 0037): an order of its own. The shop puts it into a
 * cart that nobody can change, and the store credit of the return pays for it. Costs it nothing more, the shop orders it at once. Otherwise the
 * customer has some days to pay the difference; after that the value simply stays store credit.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { addShippingMethodToCartWorkflow, createCartWorkflow } from "@medusajs/medusa/core-flows"

import { payLink } from "../checkout/pay-reminder"
import { Refusal } from "../checkout/refusal"
import type { Snapshot } from "../checkout/snapshot"
import { startPayment } from "../checkout/start-payment"
import { computeCheckoutTotals } from "../checkout/totals"
import { sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR, shareOut, toMedusaAmount, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { formatIstDate } from "../lib/time"
import { DELIVERY_PROVIDER_ID } from "../shipping/parcel"
import { tellResult, type Return, type ReturnedPiece } from "./decide"
import { replacementOf } from "./request"
import { endOfDay } from "./rules"

/** To pay the difference */
export const EXCHANGE_DAYS = 7

export type Exchange = {
  id: string
  round: number
  status: "open" | "ordered" | "ended"
  cartId: string | null
  creditPaise: Paise
  expiresAt: Date
  toldAt: Date | null
}
/** One for each round of the return that has pieces to replace */
export const exchangesOf = (sql: Sql, returnId: string): Promise<Exchange[]> =>
  sql<Exchange>(
    `select id, round, status, cart_id as "cartId", credit_paise as "creditPaise", expires_at as "expiresAt", told_at as "toldAt"
     from return_exchange where return_id = ? order by round`,
    [returnId],
  )

export const openExchange = (sql: Sql, { id, round }: Return, creditPaise: Paise) =>
  sql(
    `insert into return_exchange (id, return_id, round, credit_paise, expires_at) values (?, ?, ?, ?, ?)`,
    [letterId("rexch"), id, round, creditPaise, endOfDay(new Date(), EXCHANGE_DAYS)],
  )

/** The credit is there. Makes the cart, orders it, or waits for the customer. */
export async function workOnExchange(
  container: MedusaContainer,
  about: Return,
  exchange: Exchange,
  pieces: readonly ReturnedPiece[],
): Promise<void> {
  const sql = sqlFrom(container)
  const { id } = exchange
  if (exchange.cartId) {
    const [ordered] = await sql<{ order_id: string }>(
      "select order_id from order_ops where cart_id = ? and placed_at is not null",
      [exchange.cartId],
    )
    if (ordered) {
      await sql(
        "update return_exchange set status = 'ordered', order_id = ?, updated_at = now() where id = ? and status = 'open'",
        [ordered.order_id, id],
      )
      return
    }
  }
  if (exchange.expiresAt <= new Date()) {
    await endExchange(container, about, exchange)
    return
  }
  const cartId = exchange.cartId ?? (await makeCart(container, about, exchange, pieces))
  // The customer pays the rest, and may be doing it right now
  if (exchange.toldAt) return
  const totals = await computeCheckoutTotals(container, cartId, { paymentMethod: "online", ip: id })
  if (!totals) throw new Error(`The cart of exchange ${id} is gone`)
  if (totals.to_pay_paise === 0) {
    try {
      const started = await startPayment(container, cartId, {
        method: "online",
        seen: totals.version,
        ip: id,
      })
      if (started?.order) {
        await sql(
          "update return_exchange set status = 'ordered', order_id = ?, updated_at = now() where id = ? and status = 'open'",
          [started.order.id, id],
        )
        await tellResult(container, about, {
          key: `exchange-ordered:${id}`,
          result: "your piece has passed our check",
          next: `your replacement is on its way as order ${started.order.number}`,
        })
      }
      // Otherwise the minute job of the checkout finishes it, and we see it next time
      return
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      // Somebody is buying the same piece, or the shop is closed for a while: the next minute tries again
      if (["busy", "checkout_paused"].includes(error.body.type)) return
      await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
        severity: "warning",
        key: `exchange:${id}`,
        title: "A replacement could not be ordered by itself",
        details: `Return ${about.id}: ${error.message} The value is store credit of the customer, who can use it themselves.`,
      })
    }
  }
  await tellResult(container, about, {
    key: `exchange-open:${id}`,
    result: `your piece has passed our check, and ${formatINR(exchange.creditPaise)} is store credit in your account now`,
    next: `please log in and finish the order for your new piece until ${formatIstDate(exchange.expiresAt)}. ${
      totals.to_pay_paise > 0 ? `${formatINR(totals.to_pay_paise)} is left to pay. ` : ""
    }After that day your store credit stays, and you can use it for anything`,
    link: payLink(cartId, exchange.expiresAt),
  })
  await sql("update return_exchange set told_at = now(), updated_at = now() where id = ?", [id])
}

/** Not while a payment runs for it: then the next minutes show what becomes of it. */
async function endExchange(
  container: MedusaContainer,
  about: Return,
  { id, cartId, creditPaise }: Exchange,
): Promise<void> {
  const sql = sqlFrom(container)
  const [ended] = await sql(
    `update return_exchange set status = 'ended', updated_at = now() where id = ? and status = 'open' and not exists (
       select 1 from checkout_hold h where h.cart_id = ? and h.status in ('opening', 'active', 'confirming', 'converted')) returning id`,
    [id, cartId],
  )
  if (!ended) return
  await tellResult(container, about, {
    key: `exchange-ended:${id}`,
    result: "the time for your exchange is over",
    next: `${formatINR(creditPaise)} stays in your account as store credit. You can use it for anything in our shop`,
  })
}

async function makeCart(
  container: MedusaContainer,
  { orderId, creditCustomerId }: Return,
  { id: exchangeId, creditPaise }: Exchange,
  pieces: readonly ReturnedPiece[],
): Promise<string> {
  const sql = sqlFrom(container)
  const [order] = await sql<{ snapshot: Snapshot; email: string | null }>(
    `select a.snapshot, o.email from order_ops s join checkout_attempt a on a.id = s.attempt_id join "order" o on o.id = s.order_id where s.order_id = ?`,
    [orderId],
  )
  if (!order || !creditCustomerId) throw new Error(`Nobody to send exchange ${exchangeId} to`)
  const { snapshot } = order
  const [shipping, billing] = await Promise.all(
    ["shipping_address_id", "billing_address_id"].map((column) => addressOf(sql, orderId, column)),
  )
  // The same piece again costs exactly what the returned one brings. That is less than its worth when a part of the money went back before
  const swapped = pieces.filter(({ outcome }) => outcome === "exchange")
  const worth = swapped.map(({ value_paise }) => value_paise)
  const isLess = creditPaise < worth.reduce((sum, value) => sum + value, 0)
  const values = isLess ? shareOut(creditPaise, worth) : worth
  // Another one has its price of today
  const lines = new Map<string, { variant_id: string; quantity: number; unit_price?: string }>()
  for (const [at, piece] of swapped.entries()) {
    const variant_id = replacementOf(snapshot, piece)
    const own = piece.at_fault && !piece.exchange_variant_id
    const price = values[at] ?? 0
    const key = `${variant_id} ${own ? price : ""}`
    const line = lines.get(key) ?? {
      variant_id,
      quantity: 0,
      ...(own ? { unit_price: toMedusaAmount(price) } : {}),
    }
    lines.set(key, { ...line, quantity: line.quantity + 1 })
  }
  const { result } = await createCartWorkflow(container).run({
    input: {
      region_id: snapshot.region_id,
      sales_channel_id: snapshot.sales_channel_id,
      customer_id: creditCustomerId,
      ...(order.email ? { email: order.email } : {}),
      items: [...lines.values()],
      shipping_address: shipping,
      billing_address: billing ?? shipping,
      // Should the shop stop before the return knows this cart, the nightly clean-up finds it (src/privacy/old-carts.ts)
      metadata: { exchange_id: exchangeId },
    } as never,
  })
  const [option] = await sql<{ id: string }>(
    `select id from shipping_option where deleted_at is null and ((provider_id = ? and data->>'id' = 'standard') or id = ?)
     order by provider_id = ? desc, id limit 1`,
    [DELIVERY_PROVIDER_ID, snapshot.shipping_option_id ?? "", DELIVERY_PROVIDER_ID],
  )
  if (option) {
    await addShippingMethodToCartWorkflow(container).run({
      input: { cart_id: result.id, options: [{ id: option.id }] },
    })
  }
  // Last: from here on the cart has the rules of an exchange, and nobody can change it
  await sql(
    "insert into cart_store_credit (id, cart_id, customer_id) values (?, ?, ?) on conflict do nothing",
    [letterId("ccred"), result.id, creditCustomerId],
  )
  await sql("update return_exchange set cart_id = ?, updated_at = now() where id = ?", [
    result.id,
    exchangeId,
  ])
  return result.id
}

const PLACE = `first_name, last_name, company, address_1, address_2, city, province, postal_code, country_code, phone, metadata`
async function addressOf(sql: Sql, orderId: string, column: string) {
  const [row] = await sql<Record<string, unknown>>(
    `select ${PLACE} from order_address where id = (select ${column} from "order" where id = ?)`,
    [orderId],
  )
  if (!row) return undefined
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null))
}
