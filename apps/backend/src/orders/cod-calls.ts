/**
 * Cash orders that nobody has confirmed (Task 6.8; Flow C, OP-05; ADR 0030): after 12 hours they are on the list of customers to call, after 24
 * hours they are cancelled. Both times are settings (`cod_confirm_call_after_hours`, `cod_auto_cancel_hours`).
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { getSetting, readSetting } from "../settings"
import { cancelOrder } from "./cancel"
import { orderNumber } from "./find-for-tracking"
import { SYSTEM } from "./moves"

const hoursBefore = (now: Date, hours: number) => new Date(now.getTime() - hours * 3_600_000)

/** Every minute. The times count from the moment the order was placed. */
export async function chaseCashOrders(
  container: MedusaContainer,
  { now = new Date(), stopAt = Date.now() + 10_000 } = {},
): Promise<{ to_call: number; cancelled: number }> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const { cod_confirm_call_after_hours: callAfter, cod_auto_cancel_hours: cancelAfter } =
    await getSetting(container, "cod")
  const old = await sql<{ id: string }>(
    "select order_id as id from order_ops where status = 'cod_placed' and placed_at <= ? order by updated_at limit 50",
    [hoursBefore(now, cancelAfter)],
  )
  let cancelled = 0
  for (const { id } of old) {
    if (Date.now() >= stopAt) break
    try {
      const why = { actor: SYSTEM, code: "not_confirmed", onlyFrom: "cod_placed" } as const
      if (await cancelOrder(container, id, why)) cancelled += 1
    } catch (error) {
      logger.error(`Cash order ${id} could not be cancelled: ${errorNote(error)}`)
      // The next minute tries again, after the others: one that never works mustn't hold them up
      await sql("update order_ops set updated_at = now() where order_id = ?", [id])
    }
  }
  const due = await sql<{ display_id: number }>(
    `with due as (update order_ops set call_due_at = now(), updated_at = now()
       where status = 'cod_placed' and call_due_at is null and placed_at <= ? returning order_id)
     select o.display_id from due join "order" o on o.id = due.order_id order by o.display_id`,
    [hoursBefore(now, callAfter)],
  )
  if (due.length > 0) {
    const numbers = due.map(({ display_id }) => orderNumber(display_id))
    await alertOwner(logger, {
      severity: "warning",
      key: `cod:call:${numbers.at(-1)}`,
      title: "Please call these customers: their cash order isn't confirmed yet",
      details: `${numbers.join(", ")}. Without an answer they are cancelled ${cancelAfter} hours after the order.`,
    })
  }
  return { to_call: due.length, cancelled }
}

/** For the staff who call. Has the phone number in full, so it is only for people with a login. */
export async function cashOrdersToCall(sql: Sql) {
  const { cod_auto_cancel_hours } = await readSetting(sql, "cod")
  const rows = await sql<{
    order_id: string
    display_id: number
    name: string | null
    phone: string | null
    total_paise: number
    placed_at: Date
  }>(
    `select s.order_id, o.display_id, a.first_name as name, a.phone, (t.snapshot->>'grand_total_paise')::float8 as total_paise, s.placed_at
     from order_ops s join "order" o on o.id = s.order_id join checkout_attempt t on t.id = s.attempt_id
     left join order_address a on a.id = o.shipping_address_id
     where s.status = 'cod_placed' and s.call_due_at is not null order by s.placed_at limit 200`,
  )
  return rows.map(({ display_id, ...row }) => ({
    ...row,
    number: orderNumber(display_id),
    cancelled_at: hoursBefore(row.placed_at, -cod_auto_cancel_hours),
  }))
}
