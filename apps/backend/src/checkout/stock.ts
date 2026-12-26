/**
 * Taking pieces out of what can be sold, and giving them back (Task 6.4; CT-05, T07, T42; ADR 0024, 2.3 to 2.5; ADR 0027). Whoever changes
 * the stock of a piece comes through `withStockLocks`. The trigger `reservation_within_stock` is the second lock, in the database.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { sellable } from "../catalogue/listing"
import type { Sql } from "../lib/db"
import { heldByCart } from "../shipping/parcel"
import type { HoldLine } from "./holds"

/** The lock wasn't free in time. Says nothing about the stock. */
export class LockBusy extends Error {
  override name = "LockBusy"
}
/** The database or Medusa said clearly that there isn't enough. Anything else is a fault, never "sold out". */
export class NotEnoughStock extends Error {
  override name = "NotEnoughStock"
}

/** Less than the 5 seconds that Medusa's own steps wait, so that we give way to them */
const STOCK_WAIT_S = 4
/** One customer's own second tap; the first one may be waiting for Razorpay */
const CART_WAIT_S = 12

async function locked<T>(
  container: MedusaContainer,
  key: string,
  wait: number,
  work: () => Promise<T>,
): Promise<T> {
  let started = false
  try {
    return await container.resolve(Modules.LOCKING).execute(
      key,
      () => {
        started = true
        return work()
      },
      { timeout: wait },
    )
  } catch (error) {
    if (started) throw error
    throw new LockBusy(`No lock on ${key}`)
  }
}

/** Always the outer one: checkout, then stock, then rows of the database. */
export const withCartLock = <T>(
  container: MedusaContainer,
  cartId: string,
  work: () => Promise<T>,
): Promise<T> => locked(container, `checkout:${cartId}`, CART_WAIT_S, work)

/** One key per call, nested and sorted: several keys in one call block each other in Medusa 2.25.1 (ADR 0024, E8). */
export function withStockLocks<T>(
  container: MedusaContainer,
  itemIds: readonly (string | null)[],
  work: () => Promise<T>,
): Promise<T> {
  const keys = [...new Set(itemIds.flatMap((id) => id ?? []))].sort()
  const next = (at: number): Promise<T> => {
    const key = keys[at]
    return key === undefined ? work() : locked(container, key, STOCK_WAIT_S, () => next(at + 1))
  }
  return next(0)
}

export type Place = Pick<HoldLine, "itemId" | "locationId" | "backorder">
export type StockLook = {
  /** Where each variant is taken from. Missing: it isn't sold any more */
  places: Map<string, Place>
  /** Variants that can't be sold in this quantity, with how many are left */
  short: Map<string, number>
  /** After this cart nobody else could buy one of them */
  last: boolean
}

/**
 * What can be sold to this cart, with the reserve for the shop counter (decision 18, ADR 0008): the same rule as everywhere in the
 * shop. Counts the reservations themselves. The pieces that this cart holds already are free for it. Only binding inside the locks.
 */
export async function lookAtStock(
  sql: Sql,
  cartId: string,
  wanted: ReadonlyMap<string, number>,
): Promise<StockLook> {
  const rows = await sql<{
    variant_id: string
    item: string | null
    location: string | null
    counted: boolean
    can_sell: number
    made_to_order: boolean
  }>(
    `select v.variant_id, v.inventory_item_id as item, s.location_id as location, v.manage_inventory as counted,
            (${sellable("coalesce(s.free, 0)", "c.stock_buffer")})::int as can_sell, c.made_to_order_days is not null as made_to_order
     from cart k join catalogue_variant v on v.variant_id = any(?)
     join catalogue_product c on c.product_id = v.product_id and k.sales_channel_id = any(c.sales_channel_ids)
     left join lateral (
       select l.location_id, l.stocked_quantity - coalesce((select sum(r.quantity) from reservation_item r
           where r.inventory_item_id = l.inventory_item_id and r.location_id = l.location_id and r.deleted_at is null), 0)
         + ${heldByCart("l.inventory_item_id", "l.location_id")} as free
       from inventory_level l join sales_channel_stock_location sl on sl.stock_location_id = l.location_id
         and sl.sales_channel_id = k.sales_channel_id and sl.deleted_at is null
       where l.inventory_item_id = v.inventory_item_id and l.deleted_at is null
       order by free desc, l.location_id limit 1) s on true
     where k.id = ?`,
    [[...wanted.keys()], cartId, cartId],
  )
  const places = new Map<string, Place>()
  const short = new Map<string, number>()
  let last = false
  for (const [variantId, quantity] of wanted) {
    const row = rows.find(({ variant_id }) => variant_id === variantId)
    if (row && !row.counted) {
      places.set(variantId, { itemId: null, locationId: null, backorder: false })
    } else if (row?.item && row.location && (row.can_sell >= quantity || row.made_to_order)) {
      const backorder = row.can_sell < quantity
      last ||= row.can_sell === quantity && !row.made_to_order
      places.set(variantId, { itemId: row.item, locationId: row.location, backorder })
    } else {
      short.set(variantId, row?.location ? Math.max(row.can_sell, 0) : 0)
    }
  }
  return { places, short, last }
}

const saysNotEnough = (error: unknown): boolean =>
  /SHOP_SOLD_OUT|SHOP_NO_STOCK_ROW|^Not enough stock available/.test(
    String((error as { message?: unknown } | null)?.message ?? ""),
  )

const countedLines = (lines: readonly HoldLine[]) =>
  lines.flatMap(({ itemId, locationId, ...line }) =>
    itemId && locationId ? [{ ...line, itemId, locationId }] : [],
  )

/**
 * Reserves what isn't reserved yet, all lines or none (Medusa writes them in one transaction). Each reservation already has the id of
 * the future order line, so nothing touches the stock when the order is made. Call it inside `withStockLocks`.
 */
export async function reserveLines(
  container: MedusaContainer,
  sql: Sql,
  lines: readonly HoldLine[],
): Promise<void> {
  const counted = countedLines(lines)
  const known = await sql<{ id: string }>(
    "select line_item_id as id from reservation_item where line_item_id = any(?) and deleted_at is null",
    [counted.map(({ orderLineId }) => orderLineId)],
  )
  const missing = counted.filter(({ orderLineId }) => !known.some(({ id }) => id === orderLineId))
  if (missing.length === 0) return
  try {
    await container.resolve(Modules.INVENTORY).createReservationItems(
      missing.map((line) => ({
        line_item_id: line.orderLineId,
        inventory_item_id: line.itemId,
        location_id: line.locationId,
        quantity: line.quantity,
        allow_backorder: line.backorder,
        created_by: "checkout",
      })),
    )
  } catch (error) {
    if (!saysNotEnough(error)) throw error
    throw new NotEnoughStock((error as Error).message)
  }
}

/** Gives the pieces back. Twice does no harm. Call it inside `withStockLocks`. */
export async function freeLines(
  container: MedusaContainer,
  lines: readonly Pick<HoldLine, "orderLineId">[],
): Promise<void> {
  if (lines.length === 0) return
  await container
    .resolve(Modules.INVENTORY)
    .deleteReservationItemsByLineItem(lines.map(({ orderLineId }) => orderLineId))
}
