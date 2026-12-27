/**
 * Pieces set aside while somebody pays (Task 6.4; CO-10, CT-05, T07, T12; ADR 0024, section 2; ADR 0027).
 * opening → active → confirming → converted, or active → expired (may come back) → closed (final).
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { generateEntityId } from "@medusajs/framework/utils"

import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatIstTime } from "../lib/time"
import { releaseCoupon } from "../offers/cart-coupon"
import { orderOpsOf, OrderOpsService, type Change } from "../orders/order-ops"
import { Refusal } from "./refusal"
import { freeLines, NotEnoughStock, reserveLines, withStockLocks, type Place } from "./stock"
import { releaseCredit } from "./store-credit"

/** Against people who only block stock (ADR 0024, 2.1): so many payments may be open at once. Many phones in India share one connection. */
export const MAX_OPEN_PER_PERSON = 3
export const MAX_OPEN_PER_NETWORK = 10
/** So many cash orders may wait for their confirmation (ADR 0032). More per connection, because they wait for hours and not for minutes. */
export const MAX_CASH_PER_PHONE = 3
export const MAX_CASH_PER_NETWORK = 20

/**
 * For so long the same person can have the last pieces without paying, however often they tap Pay. After that nobody holds them for a while,
 * so that others get a chance (ADR 0033).
 */
export const LAST_PIECES_MINUTES = 45
export const PAUSE_MINUTES = 15

export type HoldStatus = "opening" | "active" | "confirming" | "converted" | "expired" | "closed"
export type Hold = {
  id: string
  cartId: string
  orderId: string
  status: HoldStatus
  expiresAt: Date
  releasedAt: Date | null
}
export type HoldLine = {
  orderLineId: string
  variantId: string
  itemId: string | null
  locationId: string | null
  quantity: number
  /** Made to order: promised without stock */
  backorder: boolean
}
export type Person = {
  customerId: string | null
  phoneHash: string | null
  networkHash: string | null
}

export const HOLD = `id, cart_id as "cartId", order_id as "orderId", status, expires_at as "expiresAt", released_at as "releasedAt"`

/** The one hold of a cart that isn't closed. After an order there is a converted one. */
export async function holdOfCart(sql: Sql, cartId: string): Promise<Hold | undefined> {
  const [hold] = await sql<Hold>(
    `select ${HOLD} from checkout_hold where cart_id = ? and status <> 'closed' order by status = 'converted' desc limit 1`,
    [cartId],
  )
  return hold
}

export async function holdById(sql: Sql, id: string): Promise<Hold | undefined> {
  const [hold] = await sql<Hold>(`select ${HOLD} from checkout_hold where id = ?`, [id])
  return hold
}

export const linesOfHold = (sql: Sql, holdId: string): Promise<HoldLine[]> =>
  sql<HoldLine>(
    `select order_line_id as "orderLineId", variant_id as "variantId", inventory_item_id as "itemId", location_id as "locationId",
       quantity, backorder from checkout_hold_line where hold_id = ? order by created_at, id`,
    [holdId],
  )

const samePlace = (a: Place, b: Place | undefined): boolean =>
  a.itemId === b?.itemId && a.locationId === b.locationId && a.backorder === b.backorder

/** The same pieces in the same quantities, whatever the ids of the lines in the cart are */
export function samePieces(
  held: readonly HoldLine[],
  wanted: readonly Pick<HoldLine, "variantId" | "quantity">[],
  places?: ReadonlyMap<string, Place>,
): boolean {
  const list = (lines: readonly Pick<HoldLine, "variantId" | "quantity">[]) =>
    lines
      .map(({ variantId, quantity }) => `${variantId}:${quantity}`)
      .sort()
      .join()
  return (
    list(held) === list(wanted) &&
    (!places || held.every((line) => samePlace(line, places.get(line.variantId))))
  )
}

/** Inside a transaction. Two tabs of one person wait for each other here, so nobody gets around the limits. */
async function oneByOne(sql: Sql, { customerId, phoneHash, networkHash }: Person): Promise<void> {
  const keys = [customerId, phoneHash, networkHash].flatMap((key) => (key ? [`holds:${key}`] : []))
  for (const key of keys.sort()) {
    await sql("select pg_advisory_xact_lock(hashtextextended(?, 0))", [key])
  }
}

/**
 * Anybody can type somebody else's phone number or email address, and must not be able to keep that person from paying. So a guest is only
 * the same person as before on the same internet connection. An account is one person everywhere: only its owner can pay with its cart.
 */
const SAME_PERSON = `((customer_id = ? and exists (select 1 from customer u where u.id = customer_id and u.has_account))
         or ((customer_id = ? or phone_hash = ?) and network_hash = ?))`
const samePerson = ({ customerId, phoneHash, networkHash }: Person) => [
  customerId,
  customerId,
  phoneHash,
  networkHash,
]

export async function checkOpenHolds(sql: Sql, cartId: string, person: Person): Promise<void> {
  const { networkHash } = person
  await oneByOne(sql, person)
  const [open] = await sql<{ person: number; network: number }>(
    `select count(*) filter (where ${SAME_PERSON})::int as person,
       count(*) filter (where network_hash = ?)::int as network
     from checkout_hold where status in ('opening', 'active') and cart_id <> ?`,
    [...samePerson(person), networkHash, cartId],
  )
  if ((open?.person ?? 0) >= MAX_OPEN_PER_PERSON || (open?.network ?? 0) >= MAX_OPEN_PER_NETWORK) {
    throw new Refusal(429, {
      type: "too_many_open",
      message:
        "You have already started other payments. Please finish one of them, or wait 15 minutes.",
    })
  }
}

/**
 * Since when this person has had some of these pieces without paying, in this cart or another, with no longer pause than `PAUSE_MINUTES`.
 * `last`: nothing would be left for others. Only then it is refused, and only online: a cash order has its own limits.
 */
export async function heldSince(
  sql: Sql,
  cartId: string,
  person: Person,
  { variantIds, last, now }: { variantIds: string[]; last: boolean; now: Date },
): Promise<Date> {
  // A changed cart gives its pieces back before the 15 minutes are over
  const [before] = await sql<{ since: Date | null; until: Date | null }>(
    `select min(coalesce(held_since, created_at)) as since, max(least(expires_at, released_at)) as until
     from checkout_hold where status in ('opening', 'active', 'expired', 'closed') and (cart_id = ? or ${SAME_PERSON})
       and least(expires_at, released_at) > ?::timestamptz - make_interval(mins => ?)
       and exists (select 1 from checkout_hold_line l where l.hold_id = checkout_hold.id and l.variant_id = any(?))`,
    [cartId, ...samePerson(person), now, PAUSE_MINUTES, variantIds],
  )
  const since = before?.since ?? now
  const minutes = (now.getTime() - since.getTime()) / 60_000
  if (last && minutes >= LAST_PIECES_MINUTES) {
    // The end of the last one; it may still be running, with other pieces beside these
    const until = before?.until?.getTime() ?? now.getTime()
    // Rounded up: at the minute that we name, it works
    const again = formatIstTime(new Date(Math.ceil(until / 60_000 + PAUSE_MINUTES) * 60_000))
    throw new Refusal(429, {
      type: "held_too_long",
      message: `These are the last pieces, and we have kept them for you for ${LAST_PIECES_MINUTES} minutes. Now others get a chance too. Please try again at ${again}.`,
    })
  }
  return since
}

/**
 * A cash order keeps its pieces for up to 24 hours without any proof that somebody wants them, so only a few may wait for their confirmation.
 * Here the phone number counts alone: we call it to confirm, and one more order wouldn't help. Paying online stays possible.
 */
export async function checkCashOrders(sql: Sql, cartId: string, person: Person): Promise<void> {
  await oneByOne(sql, person)
  const [open] = await sql<{ phone: number; network: number }>(
    `select count(*) filter (where h.phone_hash = ?)::int as phone, count(*) filter (where h.network_hash = ?)::int as network
     from order_ops o join checkout_hold h on h.id = o.hold_id
     where o.payment_method = 'cod' and o.cart_id <> ?
       and (o.status = 'cod_placed' or (o.status = 'pending_payment' and h.status in ('opening', 'active', 'confirming')))`,
    [person.phoneHash, person.networkHash, cartId],
  )
  if ((open?.phone ?? 0) >= MAX_CASH_PER_PHONE || (open?.network ?? 0) >= MAX_CASH_PER_NETWORK) {
    throw new Refusal(429, {
      type: "too_many_cash_orders",
      message:
        "Some of your cash on delivery orders aren't confirmed yet. Please confirm or cancel them first, or pay online.",
    })
  }
}

export async function newHold(
  sql: Sql,
  cartId: string,
  person: Person,
  expiresAt: Date,
  pieces: readonly Omit<HoldLine, "orderLineId">[],
  { revives = null, since = new Date() }: { revives?: string | null; since?: Date } = {},
): Promise<{ hold: Hold; lines: HoldLine[] }> {
  const [hold] = await sql<Hold>(
    `insert into checkout_hold (id, cart_id, order_id, customer_id, phone_hash, network_hash, expires_at, revives_hold_id, held_since)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?) returning ${HOLD}`,
    [
      letterId("hold"),
      cartId,
      generateEntityId(undefined, "order"),
      person.customerId,
      person.phoneHash,
      person.networkHash,
      expiresAt,
      revives,
      since,
    ],
  )
  const lines = pieces.map((piece) => ({
    ...piece,
    orderLineId: generateEntityId(undefined, "ordli"),
  }))
  for (const line of lines) {
    await sql(
      `insert into checkout_hold_line (id, hold_id, order_line_id, variant_id, inventory_item_id, location_id, quantity, backorder)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        letterId("hline"),
        (hold as Hold).id,
        line.orderLineId,
        line.variantId,
        line.itemId,
        line.locationId,
        line.quantity,
        line.backorder,
      ],
    )
  }
  return { hold: hold as Hold, lines }
}

/** Changes the status only from one of these. False: somebody else was faster, or it isn't allowed. */
export async function moveHold(
  sql: Sql,
  id: string,
  from: readonly HoldStatus[],
  to: HoldStatus,
): Promise<boolean> {
  const moved = await sql(
    "update checkout_hold set status = ?, updated_at = now() where id = ? and status = any(?) returning id",
    [to, id, from],
  )
  return moved.length > 0
}

/**
 * For good, with its order that was never paid: nothing of it can be paid as "the newest" any more. Its pieces are given back by
 * `giveBack`. Call it in a transaction. The database refuses it for a hold that is paid.
 */
export async function closeHold(
  sql: Sql,
  id: string,
  why: Change,
  from: readonly HoldStatus[] = ["opening", "active", "expired"],
): Promise<boolean> {
  const closed = await moveHold(sql, id, from, "closed")
  if (closed) {
    await sql(
      "update checkout_attempt set status = 'superseded', superseded_at = now(), updated_at = now() where hold_id = ? and status = 'open'",
      [id],
    )
    const { orderId } = (await holdById(sql, id)) as Hold
    const order = await orderOpsOf(sql, orderId)
    if (order?.status === "pending_payment") {
      await OrderOpsService.transition(sql, orderId, "closed", why)
    }
  }
  return closed
}

/**
 * Gives back the pieces and the coupon of a hold that has ended. Only if it is still ended once we have the locks: a payment or a second
 * try may have brought it back. Can run any number of times.
 */
export async function giveBack(container: MedusaContainer, holdId: string): Promise<boolean> {
  const sql = sqlFrom(container)
  const lines = await linesOfHold(sql, holdId)
  return withStockLocks(
    container,
    lines.map(({ itemId }) => itemId),
    () => giveBackLocked(container, sql, holdId, lines),
  )
}

/** The same for a caller who has the stock locks of these lines already */
export async function giveBackLocked(
  container: MedusaContainer,
  sql: Sql,
  holdId: string,
  lines: readonly HoldLine[],
): Promise<boolean> {
  const hold = await holdById(sql, holdId)
  if (!hold || !["expired", "closed"].includes(hold.status) || hold.releasedAt) return false
  await freeLines(container, lines)
  await sql(
    "update checkout_hold set released_at = now(), updated_at = now() where id = ? and status in ('expired', 'closed') and released_at is null",
    [holdId],
  )
  await releaseCoupon(sql, hold.cartId)
  await releaseCredit(sql, hold.cartId)
  return true
}

/**
 * A payment has arrived for this hold: from now on nothing ends it (ADR 0024, C2 and C3). If the pieces had been given back, they are
 * reserved again; `sold_out` only when the database says clearly that they are gone. Until `convertHoldToOrder` the hold is
 * `confirming`, and calling this again changes nothing.
 */
export async function keepHoldForPayment(
  container: MedusaContainer,
  holdId: string,
): Promise<"kept" | "converted" | "closed" | "sold_out"> {
  const sql = sqlFrom(container)
  const lines = await linesOfHold(sql, holdId)
  return withStockLocks(
    container,
    lines.map(({ itemId }) => itemId),
    () => keepHoldLocked(container, sql, holdId, lines),
  )
}

/** The same for a caller who has the stock locks of these lines already */
export async function keepHoldLocked(
  container: MedusaContainer,
  sql: Sql,
  holdId: string,
  lines: readonly HoldLine[],
): Promise<"kept" | "converted" | "closed" | "sold_out"> {
  const hold = await holdById(sql, holdId)
  if (!hold) throw new Error(`Hold ${holdId} doesn't exist`)
  if (hold.status === "confirming") return "kept"
  if (hold.status === "converted" || hold.status === "closed") return hold.status
  // The usual case, in one statement: the clean-up job can't come in between
  if (await moveHold(sql, holdId, ["active"], "confirming")) return "kept"
  // Ended. Until it is `confirming` the clean-up job may give the pieces back again, should we stop halfway
  await moveHold(sql, holdId, ["opening"], "expired")
  await sql("update checkout_hold set released_at = null where id = ? and status = 'expired'", [
    holdId,
  ])
  try {
    await reserveLines(container, sql, lines)
  } catch (error) {
    if (!(error instanceof NotEnoughStock)) throw error
    await giveBackLocked(container, sql, holdId, lines)
    return "sold_out"
  }
  if (await moveHold(sql, holdId, ["expired"], "confirming")) return "kept"
  throw new Error(`Hold ${holdId} changed under its lock`)
}

/**
 * The order counts now (ADR 0024, C6). Nothing happens to the stock: the reservations have had the ids of the order's lines since the
 * customer tapped Pay. Call it in the transaction that makes the order count. False: it was converted before.
 */
export async function convertHoldToOrder(sql: Sql, holdId: string): Promise<boolean> {
  if (await moveHold(sql, holdId, ["confirming"], "converted")) return true
  const hold = await holdById(sql, holdId)
  if (hold?.status === "converted") return false
  throw new Error(`Hold ${holdId} is ${hold?.status ?? "unknown"}, not confirming`)
}

/** Personal parts of holds that ended without an order (PRD §19). Returns how many holds were emptied. */
export async function forgetOldHolds(sql: Sql): Promise<number> {
  const rows = await sql(
    `with old as (select id from checkout_hold where status in ('expired', 'closed') and updated_at < now() - interval '7 days'
         and (phone_hash is not null or network_hash is not null or customer_id is not null)),
       a as (update checkout_attempt set buyer = null, updated_at = now() where hold_id in (select id from old) and buyer is not null)
     update checkout_hold set customer_id = null, phone_hash = null, network_hash = null where id in (select id from old) returning id`,
  )
  // The connection was only needed for the limit on open holds
  await sql(
    "update checkout_hold set network_hash = null where network_hash is not null and status = 'converted' and created_at < now() - interval '2 days'",
  )
  return rows.length
}

/** Forgets a person (AC-05): the amounts stay, who it was goes. Their open holds must have ended (`endHoldsOf`). */
export async function forgetHoldsOf(
  container: MedusaContainer,
  customerIds: string[],
  phoneHashes: string[],
): Promise<void> {
  await inTransaction(container, async (sql) => {
    const theirs = `select id from checkout_hold where customer_id = any(?) or phone_hash = any(?)`
    const who = [customerIds, phoneHashes]
    await sql(
      `update checkout_attempt set buyer = null, updated_at = now() where buyer is not null
         and hold_id in (${theirs})`,
      who,
    )
    await sql(
      `update checkout_hold set customer_id = null, phone_hash = null, network_hash = null where id in (${theirs})`,
      who,
    )
  })
}
