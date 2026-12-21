import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"

import { emitRevalidate } from "../catalogue/events"
import { sqlFrom } from "../lib/db"

/** Stock and reservations changed: listings read stock live, so only cached pages need a refresh (PD-08). */
export default async function catalogueStock({
  event: { data },
  container,
}: SubscriberArgs<{ id?: string | string[] }>): Promise<void> {
  const rows = await sqlFrom(container)<{ product_id: string }>(
    `select distinct v.product_id from inventory_level l
     join catalogue_variant v on v.inventory_item_id = l.inventory_item_id where l.id = any(?)`,
    [[data.id ?? []].flat()],
  )
  await emitRevalidate(
    container,
    rows.map((row) => row.product_id),
  )
}

export const config: SubscriberConfig = {
  event: [
    "inventory.inventory-level.created",
    "inventory.inventory-level.updated",
    "inventory.inventory-level.deleted",
  ],
  context: { subscriberId: "catalogue-stock" },
}
