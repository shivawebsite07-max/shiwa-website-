/**
 * Brings to an end what stopped halfway (Task 6.5; T31; ADR 0024, section 7). Runs every minute: orders that are paid but not made yet, and
 * customers who haven't been told. Usually it finds nothing.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { alertOwner } from "../lib/owner-alerts"
import { finishHold } from "./finish-order"
import { RETURNED } from "./gateway-payments"
import { LockBusy, withCartLock } from "./stock"
import { announceRefund } from "./tell"

/** Something is wrong if it still doesn't work after so long */
const STUCK_MS = 15 * 60_000

/** Returns how many orders were finished. */
export async function finishUnfinished(
  container: MedusaContainer,
  { stopAt = Date.now() + 20_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  let finished = 0
  while (Date.now() < stopAt) {
    const [hold] = await sql<{ id: string; cartId: string; since: Date }>(
      `update checkout_hold set check_at = now() + interval '1 minute' where id = (
         select h.id from checkout_hold h where (h.check_at is null or h.check_at <= now()) and h.updated_at <= now() - interval '1 minute' and (
           h.status = 'confirming' or (h.status = 'converted' and h.announced_at is null)
           or (h.status in ('opening', 'active', 'expired')
             and exists (select 1 from gateway_payment p where p.hold_id = h.id and p.outcome = 'accepted')))
         order by h.updated_at limit 1 for update skip locked)
       returning id, cart_id as "cartId",
         coalesce((select created_at from gateway_payment p where p.hold_id = checkout_hold.id and p.outcome = 'accepted'), created_at) as since`,
    )
    if (!hold) break
    try {
      const end = await withCartLock(container, hold.cartId, () => finishHold(container, hold.id))
      finished += 1
      logger.warn(`Hold ${hold.id} had stopped halfway and is now ${end}`)
    } catch (error) {
      const text = errorNote(error)
      logger.error(`Hold ${hold.id} could not be finished: ${text}`)
      if (Date.now() - hold.since.getTime() > STUCK_MS) {
        await alertOwner(logger, {
          severity: "critical",
          key: `hold:unfinished:${hold.id}`,
          title: "A customer has paid, but the order can't be finished",
          details: `Hold ${hold.id}. The shop tries again every minute. Please tell the developer.`,
        })
      }
    }
  }
  const untold = await sql<{ id: string }>(
    `select payment_id as id from gateway_payment where announced_at is null and outcome in ${RETURNED}
       and updated_at <= now() - interval '1 minute' order by updated_at limit 20`,
  )
  for (const { id } of untold) {
    if (Date.now() >= stopAt) break
    await announceRefund(container, id).catch(async (error: unknown) => {
      logger.error(`Nobody was told about the refund of ${id}: ${errorNote(error)}`)
      // To the back of the queue: one that never works mustn't hold up the others
      await sql("update gateway_payment set updated_at = now() where payment_id = ?", [id])
    })
  }
  return finished
}
