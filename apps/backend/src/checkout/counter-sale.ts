/**
 * A piece sold in the shop itself (Task 6.4; AD-21, T42; ADR 0024, 2.8). It takes the same lock as a payment on the website, so one last
 * piece is sold once. TODO(Task 6.8): the route for staff, with a key per tap and a note in the audit log.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { withStockLocks } from "./stock"

export type CounterSale =
  | { sold: true; left: number }
  /** `paying_until`: somebody is paying for it on the website right now */
  | { sold: false; left: number; paying_until: Date | null }

/** The reserve for the shop counter doesn't count here: it is there for exactly this (decision 18). */
export function sellAtCounter(
  container: MedusaContainer,
  { itemId, locationId, quantity }: { itemId: string; locationId: string; quantity: number },
): Promise<CounterSale> {
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("A whole number of pieces")
  return withStockLocks(container, [itemId], async () => {
    const [stock] = await sqlFrom(container)<{ free: number; until: Date | null }>(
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
    await container.resolve(Modules.INVENTORY).adjustInventory(itemId, locationId, -quantity)
    return { sold: true, left: free - quantity }
  })
}
