/**
 * A piece sold in the shop itself (Tasks 6.4 and 6.8; AD-21, T24, T42; ADR 0024, 2.8; ADR 0030). It takes the same lock as a payment on the
 * website, so one last piece is sold once. The stock and the line in the log of counter sales change together, or not at all.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { emitRevalidate } from "../catalogue/events"
import { inTransaction, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { withStockLocks } from "./stock"

export type CounterSale =
  | { sold: true; left: number }
  /** `paying_until`: somebody is paying for it on the website right now */
  | { sold: false; left: number; paying_until: Date | null }

export type CounterPiece = {
  sku: string
  title: string
  variantId: string
  productId: string
  itemId: string
  locationId: string
}

type Sale = {
  piece: Pick<CounterPiece, "sku" | "variantId" | "productId" | "itemId" | "locationId">
  quantity: number
  /** One per tap: the same key again gives the same answer and sells nothing more */
  key: string
  by: string
}

/** The pieces with this code on their label. The code of a product with sizes finds all its sizes. */
export async function findByCode(sql: Sql, code: string): Promise<CounterPiece[]> {
  return sql<CounterPiece>(
    `select v.sku, concat_ws(' · ', p.title, nullif(v.title, 'Default')) as title, v.id as "variantId", p.id as "productId",
       s.inventory_item_id as "itemId", s.location_id as "locationId"
     from product_variant v join product p on p.id = v.product_id and p.deleted_at is null
     left join jewellery_product_details d on d.product_id = p.id and d.deleted_at is null
     join lateral (select l.inventory_item_id, l.location_id from product_variant_inventory_item i
         join inventory_level l on l.inventory_item_id = i.inventory_item_id and l.deleted_at is null
       where i.variant_id = v.id and i.deleted_at is null
       order by l.stocked_quantity - l.reserved_quantity desc, l.location_id limit 1) s on true
     where v.deleted_at is null and v.manage_inventory and (upper(v.sku) = ? or d.product_code = ?)
     order by upper(v.sku) = ? desc, v.variant_rank, v.sku limit 50`,
    [code, code, code],
  )
}

/** The reserve for the shop counter doesn't count here: it is there for exactly this (decision 18). */
export async function sellAtCounter(
  container: MedusaContainer,
  { piece, quantity, key, by }: Sale,
): Promise<CounterSale> {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("A whole number of pieces")
  const { itemId, locationId } = piece
  const sale = await withStockLocks(container, [itemId], () =>
    inTransaction(container, async (sql): Promise<CounterSale & { again?: true }> => {
      // Two taps with one key wait here, also when they name different pieces
      await sql("select pg_advisory_xact_lock(hashtextextended(?, 0))", [`counter:${key}`])
      const [before] = await sql<{ variant_id: string; quantity: number; left: number }>(
        `select variant_id, quantity, left_after as "left" from counter_sale where key = ?`,
        [key],
      )
      if (before) {
        if (before.variant_id === piece.variantId && before.quantity === quantity) {
          return { sold: true, left: before.left, again: true }
        }
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "This key was used for another sale. Every sale needs its own key.",
        )
      }
      // First the lock on the row, then the look. In one statement we would wait for a reservation of the website and still not see it, because
      // a statement sees the database as it was when it began. So this holds even if the lock in Redis is lost
      await sql(
        "select id from inventory_level where inventory_item_id = ? and location_id = ? and deleted_at is null for update",
        [itemId, locationId],
      )
      const [stock] = await sql<{ free: number; until: Date | null }>(
        `select (l.stocked_quantity - coalesce((select sum(r.quantity) from reservation_item r
             where r.inventory_item_id = l.inventory_item_id and r.location_id = l.location_id and r.deleted_at is null
               and not coalesce(r.allow_backorder, false)), 0))::int as free,
           (select min(h.expires_at) from checkout_hold h join checkout_hold_line hl on hl.hold_id = h.id
             where h.status = 'active' and hl.inventory_item_id = l.inventory_item_id and hl.location_id = l.location_id
               and not hl.backorder) as until
         from inventory_level l where l.inventory_item_id = ? and l.location_id = ? and l.deleted_at is null`,
        [itemId, locationId],
      )
      const free = Math.max(stock?.free ?? 0, 0)
      if (free < quantity) return { sold: false, left: free, paying_until: stock?.until ?? null }
      // Not Medusa's `adjustInventory`: it has its own transaction, and a crash in between would leave a sale without its line in the log
      await sql(
        `update inventory_level set stocked_quantity = stocked_quantity - ?, updated_at = now(),
           raw_stocked_quantity = jsonb_build_object('value', trim_scale(stocked_quantity - ?)::text, 'precision', 20)
         where inventory_item_id = ? and location_id = ? and deleted_at is null`,
        [quantity, quantity, itemId, locationId],
      )
      const left = free - quantity
      await sql(
        `insert into counter_sale (id, key, sku, variant_id, inventory_item_id, location_id, quantity, left_after, sold_by)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          letterId("csale"),
          key,
          piece.sku,
          piece.variantId,
          itemId,
          locationId,
          quantity,
          left,
          by,
        ],
      )
      return { sold: true, left }
    }),
  )
  const { again, ...answer } = sale as CounterSale & { again?: true }
  // Medusa tells the shop's pages when it changes the stock itself. Listings read the stock live
  if (answer.sold && !again) await emitRevalidate(container, [piece.productId])
  return answer as CounterSale
}

export type CounterSaleRow = {
  id: string
  sku: string
  quantity: number
  left_after: number
  sold_by: string
  created_at: Date
}
export const listCounterSales = (sql: Sql, { limit, offset }: { limit: number; offset: number }) =>
  sql<CounterSaleRow>(
    `select id, sku, quantity, left_after, sold_by, created_at from counter_sale order by created_at desc, id limit ? offset ?`,
    [limit, offset],
  )
