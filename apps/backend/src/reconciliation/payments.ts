/**
 * Compares Razorpay's list of payments with ours (Task 6.7; T31; PRD §10 "Reconciliation", §11; ADR 0029). What the webhook and the browser
 * should have brought, and didn't, goes the same way as always: `confirmOrderFromPayment`.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { confirmOrderFromPayment, TryLater } from "../checkout/confirm-payment"
import { sqlFrom, type Sql } from "../lib/db"
import { alertOwner } from "../lib/owner-alerts"
import { razorpayFrom } from "../lib/razorpay"
import { scrubText } from "../lib/scrub"
import { orderNumber } from "../orders/find-for-tracking"
import { recordRun, type Found } from "./runs"

const HOUR = 60 * 60_000
/** A payment this young is probably being worked on right now */
const TOO_YOUNG_MS = 5 * 60_000

/** Null when it didn't run or failed (see `reconciliation_run`). */
export const reconcilePayments = (
  container: MedusaContainer,
  { hours, now = new Date() }: { hours: number; now?: Date },
): Promise<Found | null> =>
  recordRun(container, hours > 24 ? "payments_week" : "payments", () =>
    compare(container, hours, now),
  )

async function compare(container: MedusaContainer, hours: number, now: Date): Promise<Found> {
  const client = razorpayFrom(process.env)
  // Nobody can have paid
  if (!client) return { checked: 0, fixed: 0, mismatches: 0, details: { keys: "not set" } }
  const listed = await client.paymentsBetween(new Date(now.getTime() - hours * HOUR), now)
  const captured = listed.filter(({ status }) => status === "captured")
  const sql = sqlFrom(container)
  const settled = await settledOf(
    sql,
    captured.map(({ id }) => id),
  )
  const open = captured.filter(
    ({ id, created_at }) => !settled.has(id) && created_at * 1000 <= now.getTime() - TOO_YOUNG_MS,
  )
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const results: Record<string, string[]> = {}
  // Oldest first: when two payments compete for one order, the first one counts
  for (const { id } of open.sort((a, b) => a.created_at - b.created_at)) {
    let result: string
    try {
      result = await confirmOrderFromPayment(container, id, "reconciliation")
    } catch (error) {
      result = error instanceof TryLater ? "later" : "error"
      const text = scrubText(error instanceof Error ? error.message : String(error))
      logger.error(`Payment ${id} could not be compared: ${text}`)
    }
    results[result] = [...(results[result] ?? []), id]
  }
  const made = results.confirmed ?? []
  if (made.length > 0) await tellAboutMissing(container, sql, made)
  // One payment that can't be worked on doesn't stop the others, but the run doesn't count as fine
  const failed = results.error ?? []
  if (failed.length > 0) {
    await alertOwner(logger, {
      severity: "critical",
      key: "reconciliation:payments:error",
      title: "Money has arrived, but the shop can't work on it",
      details: `Payments ${failed.slice(0, 10).join(", ")}. The shop tries again every 15 minutes. Please tell the developer, and see runbook 4.`,
    })
  }
  return {
    checked: captured.length,
    fixed: made.length,
    mismatches: open.length - made.length,
    ...(open.length > 0 ? { details: results } : {}),
  }
}

/** Payments with nothing left to do. One that counts but whose order isn't finished still has. */
async function settledOf(sql: Sql, ids: string[]): Promise<Set<string>> {
  const rows = await sql<{ id: string }>(
    `select p.payment_id as id from gateway_payment p left join checkout_hold h on h.id = p.hold_id
     where p.payment_id = any(?) and (p.outcome <> 'accepted' or h.status = 'converted')`,
    [ids],
  )
  return new Set(rows.map(({ id }) => id))
}

/** The normal ways should have made these orders, so the owner should know. Double, late and odd payments have their own alerts. */
async function tellAboutMissing(
  container: MedusaContainer,
  sql: Sql,
  paymentIds: string[],
): Promise<void> {
  const orders = await sql<{ display_id: number }>(
    `select o.display_id from gateway_payment p join "order" o on o.id = p.order_id where p.payment_id = any(?) order by o.display_id`,
    [paymentIds],
  )
  await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
    severity: "warning",
    key: `reconciliation:missing:${paymentIds[0]}`,
    title: "Orders were missing, and are there now",
    details: `${orders.map(({ display_id }) => orderNumber(display_id)).join(", ")}. The customers had paid, but Razorpay's message didn't arrive. The regular check has made the orders. If this happens often, please tell the developer.`,
  })
}
