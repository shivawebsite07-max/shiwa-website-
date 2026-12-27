/**
 * Orders that are over (Task 7.4; PRD §10). When the days for a return have passed, an order is closed. And orders that nobody has finished for weeks
 * are named to the owner once a week, because an open order keeps the buyer's address, also after "Delete my data" (ADR 0017).
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { inTransaction, sqlFrom } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { windowOf } from "../returns/rules"
import { getSetting } from "../settings"
import { orderNumber } from "./find-for-tracking"
import { DONE, SYSTEM } from "./moves"
import { OrderOpsService } from "./order-ops"

/** Every night. Returns how many were closed. */
export async function closeOldOrders(
  container: MedusaContainer,
  now = new Date(),
): Promise<number> {
  const sql = sqlFrom(container)
  const settings = await getSetting(container, "returns")
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  // A piece that didn't pass the check must be on its way back to the customer first
  const orders = await sql<{ id: string; delivered_at: Date }>(
    `select s.order_id as id, max(h.created_at) as delivered_at from order_ops s
     join order_ops_history h on h.order_id = s.order_id and h.to_status = 'delivered'
     where s.status in ('delivered', 'return_rejected', 'qc_failed') and not exists (
       select 1 from return_request r join return_piece p on p.return_id = r.id
       where r.order_id = s.order_id and p.result = 'failed' and r.sent_back_at is null)
     group by s.order_id order by 2 limit 2000`,
  )
  let closed = 0
  for (const { id, delivered_at } of orders) {
    const window = windowOf(delivered_at, settings, now)
    if (window.can_return || window.can_report) continue
    try {
      await inTransaction(container, (tx) =>
        OrderOpsService.transition(tx, id, "closed", {
          actor: SYSTEM,
          reason: "The days for a return are over",
        }),
      )
      closed += 1
    } catch (error) {
      // For example a return that is just being asked for
      logger.warn(`Order ${id} stays open: ${errorNote(error)}`)
    }
  }
  return closed
}

/** An order that isn't finished after this time was forgotten */
const FORGOTTEN_DAYS = 30
/** Once a week. Returns how many there are. */
export async function remindOfOpenOrders(container: MedusaContainer): Promise<number> {
  const rows = await sqlFrom(container)<{ number: number; status: string }>(
    `select o.display_id as number, s.status from order_ops s join "order" o on o.id = s.order_id
     where s.placed_at < now() - make_interval(days => ?) and s.status <> all(?) order by s.placed_at`,
    [FORGOTTEN_DAYS, [...DONE]],
  )
  if (rows.length === 0) return 0
  const named = rows.slice(0, 20).map(({ number, status }) => `${orderNumber(number)} (${status})`)
  const more = rows.length - named.length
  await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
    severity: "warning",
    key: "orders:forgotten",
    title: `${rows.length} orders are older than ${FORGOTTEN_DAYS} days and not finished`,
    details: `${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}. Please finish them: an open order keeps the customer's address.`,
  })
  return rows.length
}
