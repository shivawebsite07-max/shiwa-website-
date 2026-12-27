/** What is due for refunds, every minute, every hour and every morning (Task 7.2; PRD §10, §11; ADR 0035). */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { requestRefund } from "../checkout/gateway-payments"
import { callName, contactOfRefund, tellCustomer } from "../checkout/tell"
import { inTransaction, sqlFrom } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { razorpayFrom } from "../lib/razorpay"
import { orderNumber } from "../orders/find-for-tracking"
import { recordRun, type Found } from "../reconciliation/runs"
import { leftOfCancelled } from "./requests"
import type { RefundWay } from "./rules"
import { sendRefund, takeRefund } from "./send"

/** Emitted when the money is on its way for good, with { id }. Subscribers must bear it twice. The credit note doesn't wait for it (src/invoicing). */
export const REFUND_COMPLETED = "refund.completed"

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

/** Every minute: sends approved refunds, looks again at those without an answer, and tells customers. */
export async function workOnRefunds(
  container: MedusaContainer,
  { stopAt = Date.now() + 10_000 } = {},
): Promise<void> {
  while (Date.now() < stopAt && (await sendRefund(container))) {
    // One after the other
  }
  const done = await sqlFrom(container)<{ id: string }>(
    "select id from refund_request where status = 'completed' and told_at is null order by done_at limit 50",
  )
  for (const { id } of done) {
    if (Date.now() >= stopAt) return
    try {
      await tellRefund(container, id)
    } catch (error) {
      loggerOf(container).error(`Refund ${id}: the customer isn't told yet: ${errorNote(error)}`)
    }
  }
}

/** The money was sent: the customer hears it, with the bank's number when there is one. Every step may be done twice. */
async function tellRefund(container: MedusaContainer, id: string): Promise<void> {
  const sql = sqlFrom(container)
  const [row] = await sql<{
    orderId: string | null
    attemptId: string | null
    amountPaise: Paise
    reference: string | null
    number: number | null
    way: RefundWay
  }>(
    `select r.order_id as "orderId", p.attempt_id as "attemptId", r.amount_paise::float8 as "amountPaise",
       coalesce(r.utr, r.gateway_refund_id) as reference, r.way, o.display_id as number from refund_request r
     left join gateway_payment p on p.payment_id = r.payment_id
     left join "order" o on o.id = r.order_id and not o.is_draft_order where r.id = ?`,
    [id],
  )
  if (!row) return
  const contact = await contactOfRefund(sql, row)
  if (contact) {
    await tellCustomer(container, contact, {
      event: REFUND_COMPLETED,
      template: "refund_processed",
      params: {
        name: callName(contact.name),
        amount_paise: row.amountPaise,
        number: row.number === null ? null : orderNumber(row.number),
        to: row.way,
        reference: row.reference ?? id,
      },
      key: `refund-processed:${id}`,
      ...(row.orderId ? { orderId: row.orderId } : {}),
    })
  }
  await container.resolve(Modules.EVENT_BUS).emit({ name: REFUND_COMPLETED, data: { id } })
  await sql("update refund_request set told_at = now(), updated_at = now() where id = ?", [id])
}

/** Razorpay's list is compared this far back. A bank may take some days to refuse */
const DAYS_BACK = 7
const DAY = 24 * 60 * 60 * 1000
/** Normally a refund is through within a day; after this time a person should ask Razorpay */
const STUCK_DAYS = 5

/**
 * Every hour: Razorpay's refunds against ours, in both directions (PRD §10 "Refunds started vs refunds processed"). And cancelled orders whose money
 * could not go back at that moment, because a bank had it.
 */
export const checkRefunds = (container: MedusaContainer, now = new Date()): Promise<Found | null> =>
  recordRun(container, "refunds", async () => {
    const client = razorpayFrom(process.env)
    if (!client) return { checked: 0, fixed: 0, mismatches: 0, details: { keys: "not set" } }
    const sql = sqlFrom(container)
    const results: Record<string, string[]> = {}
    const note = (what: string, id: string) => (results[what] = [...(results[what] ?? []), id])
    const listed = await client.refundsBetween(new Date(now.getTime() - DAYS_BACK * DAY), now)
    for (const refund of listed) {
      try {
        const taken = await takeRefund(container, refund)
        if (taken !== "nothing" && taken !== "not_ours") note(taken, refund.id)
      } catch (error) {
        // One that doesn't fit our books mustn't hide the others
        note("not_taken", refund.id)
        loggerOf(container).error(`Refund ${refund.id}: ${errorNote(error)}`)
        await alertOwner(loggerOf(container), {
          severity: "critical",
          key: `refund:not-taken:${refund.id}`,
          title: `A refund of ${formatINR(refund.amount)} at Razorpay doesn't fit the shop's books`,
          details: `Refund ${refund.id}, payment ${refund.payment_id}. Please follow runbook 5.`,
        })
      }
    }
    for (const { paymentId, orderId } of await leftOfCancelled(sql)) {
      await inTransaction(container, (tx) =>
        requestRefund(tx, { reason: "order_cancelled", paymentId, orderId }),
      )
    }
    for (const { orderId } of await leftOfCancelled(sql)) note("cancelled_not_all_back", orderId)
    const stuck = await sql<{ id: string; amountPaise: Paise }>(
      `select id, amount_paise::float8 as "amountPaise" from refund_request where provider = 'razorpay' and status = 'started'
         and started_at < ?::timestamptz - make_interval(days => ?) order by started_at`,
      [now, STUCK_DAYS],
    )
    for (const { id, amountPaise } of stuck) {
      note("stuck", id)
      await alertOwner(loggerOf(container), {
        severity: "critical",
        key: `refund:stuck:${id}`,
        title: `A refund of ${formatINR(amountPaise)} has been on its way for more than ${STUCK_DAYS} days`,
        details: `Refund ${id}. Please follow runbook 5.`,
      })
    }
    return {
      checked: listed.length,
      fixed: (results.completed ?? []).length + (results.failed ?? []).length,
      mismatches: ["foreign", "not_taken", "cancelled_not_all_back"].reduce(
        (sum, what) => sum + (results[what] ?? []).length,
        stuck.length,
      ),
      ...(Object.keys(results).length > 0 ? { details: results } : {}),
    }
  })

/** Every morning: which refunds the shop has sent by itself since yesterday (PRD §11: "The owner sees a daily list"), and which ones wait. */
export async function tellOwnerAboutRefunds(
  container: MedusaContainer,
  now = new Date(),
): Promise<void> {
  const rows = await sqlFrom(container)<{
    id: string
    reason: string
    status: string
    amountPaise: Paise
    automatic: boolean
    /** A cash customer has given an account and waits for the money */
    toSend: boolean
  }>(
    `select r.id, r.reason, r.status, r.amount_paise::float8 as "amountPaise", r.approval = 'none' as automatic, p.id is not null as "toSend"
     from refund_request r left join payout_account p on p.refund_request_id = r.id
     where (r.approval = 'none' and r.created_at >= ?::timestamptz - interval '1 day') or r.status = 'requested'
       or (r.status = 'failed' and r.next_try_at is null) or p.id is not null order by r.created_at`,
    [now],
  )
  const left = await leftOfCancelled(sqlFrom(container))
  if (rows.length + left.length === 0) return
  const lines = (title: string, list: { amountPaise: Paise; reason: string }[]) =>
    list.length === 0
      ? []
      : [
          `${title}: ${list.length}, ${formatINR(list.reduce((sum, { amountPaise }) => sum + amountPaise, 0))}`,
          ...list
            .slice(0, 15)
            .map((row) => `- ${formatINR(row.amountPaise)}, ${WHY[row.reason] ?? row.reason}`),
        ]
  await alertOwner(loggerOf(container), {
    severity: "info",
    key: `refunds:day:${now.toISOString().slice(0, 10)}`,
    title: "Refunds: your daily list",
    details: [
      ...lines(
        "Sent back by the shop's own rules",
        rows.filter(({ automatic, status }) => automatic && status !== "failed"),
      ),
      ...lines(
        "Waiting for approval",
        rows.filter(({ status }) => status === "requested"),
      ),
      ...lines(
        "Cash orders: please send the money by UPI or bank transfer, runbook 9",
        rows.filter(({ toSend }) => toSend),
      ),
      ...lines(
        "Failed, runbook 5",
        rows.filter(({ status }) => status === "failed"),
      ),
      ...lines(
        "Cancelled orders whose money hasn't all gone back: please make a refund for the rest",
        left.map(({ orderId, leftPaise }) => ({ amountPaise: leftPaise, reason: orderId })),
      ),
    ].join("\n"),
  })
}

const WHY: Record<string, string> = {
  duplicate_payment: "paid twice",
  paid_but_sold: "paid late, piece sold",
  paid_too_late: "paid too late",
  paid_coupon_used: "paid late, coupon used up",
  paid_credit_used: "paid late, store credit used up",
  order_cancelled: "order cancelled",
  returned: "piece returned",
  undelivered: "parcel came back",
  goodwill: "goodwill",
}
