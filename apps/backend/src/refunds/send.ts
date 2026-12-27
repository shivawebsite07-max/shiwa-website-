/**
 * Sending approved refunds through Razorpay (Task 7.2; PRD §10, §11; T20, T36, T39; rule 4; ADR 0035).
 *
 * 1. In one transaction: the amount is set aside in `payment_balance` and the request is "started". The database refuses too much.
 * 2. Razorpay is asked which refunds the payment has. Is ours there already, it isn't sent again.
 * 3. It is sent, with the key that the request got when it was made. The same key again never sends money twice.
 * 4. What Razorpay says about the refund decides, never what a webhook says: completed, failed, or still on its way.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { RAZORPAY } from "../checkout/attempts"
import { noteException } from "../checkout/gateway-payments"
import { holdAgain, isDisputed, makeRoom, WAITS_FOR_BANK } from "../disputes/disputes"
import { balanceOf, LedgerService, TooMuchBack } from "../ledger/service"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { formatINR } from "../lib/money"
import { readSetting } from "../settings"
import { alertOwner } from "../lib/owner-alerts"
import {
  RazorpayError,
  razorpayFrom,
  type RazorpayClient,
  type RazorpayRefund,
} from "../lib/razorpay"
import { refundById, type RefundRow } from "./requests"
import { nextTry } from "./rules"

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

/** So long a request belongs to one worker. A worker that died has lost it afterwards. */
const LEASE = "3 minutes"
/** No clear answer: minutes until we look again. The money may be on its way, so it stays set aside. */
const UNCLEAR_MINUTES = [1, 5, 15, 60]
/** Razorpay has it and works on it */
const PENDING_MINUTES = 60
/** After so many tries without an answer the owner hears of it */
const TRIES_TO_ALERT = 3

type Claimed = RefundRow | "none" | "taken" | "too_much" | "waits"

/** Takes one refund that is due and sets its money aside. */
const claim = (container: MedusaContainer, id: string | null): Promise<Claimed> =>
  inTransaction(container, async (sql) => {
    const isDue = `provider = ? and way = 'original' and status in ('approved', 'failed', 'started') and next_try_at <= now() and id = coalesce(?, id)`
    const [due] = await sql<{ id: string; paymentId: string }>(
      `select id, payment_id as "paymentId" from refund_request where ${isDue} order by next_try_at, id limit 1`,
      [RAZORPAY, id],
    )
    if (!due) return "none"
    // First the payment, then the refund, as everywhere: so nobody waits for each other, and a dispute can't come in between
    await balanceOf(sql, due.paymentId, { lock: true })
    const [mine] = await sql(`select 1 from refund_request where ${isDue} for update`, [
      RAZORPAY,
      due.id,
    ])
    if (!mine) return "taken"
    const row = (await refundById(sql, due.id)) as RefundRow
    // Otherwise the customer could get the money twice, from the bank and from us. `syncDispute` lets it go on
    if (row.status !== "started" && (await isDisputed(sql, row.paymentId))) {
      await sql(
        "update refund_request set next_try_at = now() + interval '1 day', last_error = ?, updated_at = now() where id = ?",
        [WAITS_FOR_BANK, row.id],
      )
      return "waits"
    }
    if (row.status !== "started") {
      try {
        // A savepoint, so that a refusal of the database doesn't end this transaction
        await sql("savepoint hold")
        await LedgerService.holdRefund(sql, row)
      } catch (error) {
        if (!(error instanceof TooMuchBack)) throw error
        await sql("rollback to savepoint hold")
        await sql(
          `update refund_request set status = 'failed', next_try_at = null, failures = failures + 1, updated_at = now(),
             last_error = 'There is not enough left of this payment' where id = ?`,
          [row.id],
        )
        return "too_much"
      }
    }
    await sql(
      `update refund_request set status = 'started', started_at = coalesce(started_at, now()), attempts = attempts + 1,
         next_try_at = now() + interval '${LEASE}', updated_at = now() where id = ?`,
      [row.id],
    )
    return { ...row, status: "started", attempts: row.attempts + 1 }
  })

/** Works on this refund, or on the one that waits longest. False when nothing is due. Never throws for a problem of the refund. */
export async function sendRefund(
  container: MedusaContainer,
  id: string | null = null,
): Promise<boolean> {
  const client = razorpayFrom(process.env)
  if (!client) return false
  let row = await claim(container, id)
  // Another worker was faster. Is there one for us?
  while (row === "taken" && id === null) row = await claim(container, id)
  if (row === "none" || row === "taken") return false
  if (row === "waits") return true
  const logger = loggerOf(container)
  if (row === "too_much") {
    await alertOwner(logger, {
      severity: "critical",
      key: "refund:too-much",
      title: "A refund was stopped: more would go back than was paid",
      details: "Nothing was sent. See the failed refunds in the shop's list, and runbook 5.",
    })
    return true
  }
  try {
    await send(container, client, row)
  } catch (error) {
    if (error instanceof RazorpayError && error.kind === "refused") {
      await refused(container, row, error.message)
    } else {
      await unclear(container, row, error)
    }
  }
  return true
}

async function send(
  container: MedusaContainer,
  client: RazorpayClient,
  row: RefundRow,
): Promise<void> {
  const there = await client.refundsOf(row.paymentId)
  // One of ours that failed doesn't stop this try. Whether the same key gives a new one, Razorpay's answer below shows
  for (const one of there) if (one.status !== "failed") await takeRefund(container, one)
  const now = await refundById(sqlFrom(container), row.id)
  // It was there already: sent before, or by hand in Razorpay's dashboard
  if (
    now?.status !== "started" ||
    there.some((one) => isOurs(row, one) && one.status !== "failed")
  ) {
    return
  }
  await sqlFrom(container)(
    "update refund_request set sent_at = coalesce(sent_at, now()), updated_at = now() where id = ?",
    [row.id],
  )
  const made = await client.refund({
    key: row.key,
    requestId: row.id,
    paymentId: row.paymentId,
    amountPaise: row.amountPaise,
  })
  await takeRefund(container, made, { requestId: row.id, isAnswer: true })
}

const isOurs = (row: RefundRow, refund: RazorpayRefund): boolean =>
  refund.request_id === row.id || refund.id === row.gatewayRefundId

/** Razorpay said no, so nothing was sent: the money is free again, and we try later */
async function refused(container: MedusaContainer, row: RefundRow, text: string): Promise<void> {
  const failures = await inTransaction(container, async (sql) => {
    await balanceOf(sql, row.paymentId, { lock: true })
    const now = await refundById(sql, row.id, { lock: true })
    if (now?.status !== "started") return null
    return fail(sql, now, text)
  })
  if (failures !== null) await warnAboutFailure(container, row, failures, text)
}

/** Counts a failure in the caller's transaction. Returns which one it was. */
async function fail(sql: Sql, row: RefundRow, text: string, last = false): Promise<number> {
  const failures = row.failures + 1
  await LedgerService.releaseRefund(sql, row)
  await holdAgain(sql, row.paymentId)
  await sql(
    `update refund_request set status = 'failed', failures = ?, next_try_at = ?, last_error = ?, updated_at = now() where id = ?`,
    [failures, last ? null : nextTry(failures, new Date()), text.slice(0, 200), row.id],
  )
  return failures
}

async function warnAboutFailure(
  container: MedusaContainer,
  row: RefundRow,
  failures: number,
  text: string,
  last = false,
): Promise<void> {
  const again = !last && nextTry(failures, new Date()) !== null
  await alertOwner(loggerOf(container), {
    severity: again ? "warning" : "critical",
    key: `refund:failed:${row.id}:${failures}`,
    title: `Razorpay hasn't sent a refund of ${formatINR(row.amountPaise)}`,
    details: `Refund ${row.id}, payment ${row.paymentId}. Razorpay says: ${text}. ${
      again
        ? "The shop tries again by itself. Often the balance at Razorpay is too low: then add money there."
        : "The shop has stopped trying. Please follow runbook 5."
    }`,
  })
}

/** No answer, or one we don't understand: the money may be on its way. It stays set aside, and we look again. */
async function unclear(container: MedusaContainer, row: RefundRow, error: unknown): Promise<void> {
  const text = error instanceof RazorpayError ? error.message : "Unexpected error, see the log"
  if (!(error instanceof RazorpayError)) {
    loggerOf(container).error(`Refund ${row.id}: ${errorNote(error)}`)
  }
  const minutes = UNCLEAR_MINUTES[Math.min(row.attempts, UNCLEAR_MINUTES.length) - 1] ?? 60
  await sqlFrom(container)(
    `update refund_request set next_try_at = now() + make_interval(mins => ?), last_error = ?, updated_at = now()
     where id = ? and status = 'started'`,
    [minutes, text.slice(0, 200), row.id],
  )
  const urgent = error instanceof RazorpayError && ["keys", "odd_answer"].includes(error.kind)
  if (row.attempts >= TRIES_TO_ALERT || urgent) {
    await alertOwner(loggerOf(container), {
      severity: "critical",
      key: `refund:unclear:${row.id}`,
      title: `It isn't known whether a refund of ${formatINR(row.amountPaise)} was sent`,
      details: `Refund ${row.id}, payment ${row.paymentId}. ${text}. The shop goes on looking and never sends it twice. Please don't send it by hand; see runbook 5.`,
    })
  }
}

export type Taken = "nothing" | "completed" | "failed" | "pending" | "foreign" | "not_ours"

/**
 * Brings our books in line with one refund as Razorpay shows it now. May run at any time, twice, and in any order (T39). A refund without a
 * request of ours was made by hand: it goes into the ledger, and the owner hears of it.
 */
export async function takeRefund(
  container: MedusaContainer,
  refund: RazorpayRefund,
  {
    requestId = refund.request_id,
    isAnswer = false,
  }: {
    /** For one that was sent by hand: the request that it belongs to */
    requestId?: string | null
    /** Razorpay has just given it to us as the answer to our own try */
    isAnswer?: boolean
  } = {},
): Promise<Taken> {
  let failed: { row: RefundRow; failures: number; last: boolean } | undefined
  const result = await inTransaction(container, async (sql): Promise<Taken> => {
    const [paid] = await sql<{ orderId: string | null }>(
      `select order_id as "orderId" from payment_balance where payment_id = ? for update`,
      [refund.payment_id],
    )
    // Somebody else's payment, or one that never counted: Razorpay sends uncaptured money back by itself
    if (!paid) return "not_ours"
    const row = await requestOf(sql, refund, requestId)
    if (!row) return takeForeign(sql, refund, paid.orderId)
    if (row.status === "completed" || row.status === "rejected") {
      if (row.gatewayRefundId === refund.id || refund.status !== "processed") return "nothing"
      return takeForeign(sql, refund, paid.orderId)
    }
    if (refund.amount !== row.amountPaise) return takeForeign(sql, refund, paid.orderId)
    if (refund.status === "processed") return complete(sql, row, refund)
    if (refund.status === "failed") {
      const seenBefore = row.failedRefundIds.includes(refund.id)
      if (row.status !== "started" || (seenBefore && !isAnswer)) return "nothing"
      await sql(
        `update refund_request set gateway_refund_id = ?, failed_refund_ids = failed_refund_ids || to_jsonb(?::text) where id = ?`,
        [refund.id, refund.id, row.id],
      )
      // The same key gave us the refund that has failed before. Another try would do so too
      const text = "The refund failed at Razorpay or at the bank"
      failed = { row, failures: await fail(sql, row, text, seenBefore), last: seenBefore }
      return "failed"
    }
    if (row.status !== "started") {
      // We had given it up, but it is on its way
      await makeRoom(sql, row.paymentId, row.amountPaise)
      await LedgerService.holdRefund(sql, row)
    }
    await setRefundId(sql, row.id, refund.id)
    await sql(
      `update refund_request set status = 'started', started_at = coalesce(started_at, now()), last_error = null, updated_at = now(),
         next_try_at = now() + make_interval(mins => ?) where id = ?`,
      [PENDING_MINUTES, row.id],
    )
    return "pending"
  })
  if (failed) {
    await warnAboutFailure(
      container,
      failed.row,
      failed.failures,
      "the refund failed there or at the bank",
      failed.last,
    )
  }
  if (result === "foreign") {
    const [same] = await sqlFrom(container)<{ id: string }>(
      "select id from refund_request where payment_id = ? and status = 'requested' and amount_paise = ? order by created_at limit 1",
      [refund.payment_id, refund.amount],
    )
    const isGoodwill = await countsAsGoodwill(sqlFrom(container), refund.payment_id)
    await alertOwner(loggerOf(container), {
      severity: "warning",
      key: `refund:foreign:${refund.id}`,
      title: `A refund of ${formatINR(refund.amount)} was made outside the shop`,
      details: `Refund ${refund.id}, payment ${refund.payment_id}. Somebody made it in Razorpay's dashboard. It is in the ledger now. Please check that it is right.${
        same
          ? ` Refund ${same.id} over the same amount still waits for approval: if it is the same one, please refuse it, or the customer gets the money twice.`
          : ""
      }${
        isGoodwill
          ? " Its credit note counts as goodwill, so the GST of the order stays as it was. Did a piece come back? Then tell your accountant, and next time ask for the refund in the shop."
          : ""
      }`,
    })
  }
  return result
}

/** What a refund from the dashboard was for, only the order can say: cancelled, or came back undelivered. Otherwise its credit note doesn't lower the GST (ADR 0040) */
async function countsAsGoodwill(sql: Sql, paymentId: string): Promise<boolean> {
  const [row] = await sql(
    `select 1 from payment_balance b join invoice i on i.order_id = b.order_id join order_ops s on s.order_id = b.order_id
     where b.payment_id = ? and s.status not in ('cancelled', 'rto_received')`,
    [paymentId],
  )
  return row !== undefined && !(await readSetting(sql, "invoice")).goodwill_reduces_gst
}

const setRefundId = (sql: Sql, id: string, refundId: string) =>
  sql("update refund_request set gateway_refund_id = ?, updated_at = now() where id = ?", [
    refundId,
    id,
  ])

/** The request that this refund belongs to. One made by hand belongs to a request over the same amount that we haven't sent ourselves yet. */
async function requestOf(
  sql: Sql,
  refund: RazorpayRefund,
  requestId: string | null,
): Promise<RefundRow | undefined> {
  const [found] = await sql<{ id: string }>(
    `select id from refund_request where payment_id = ? and provider = ? and way = 'original' and (id = ? or gateway_refund_id = ?
       or (?::text is null and sent_at is null and gateway_refund_id is null and status in ('approved', 'started', 'failed')
         and amount_paise = ? and ? <> 'failed'
         and not exists (select 1 from money_ledger l where l.type = 'refund' and l.reference = ?)))
     order by (gateway_refund_id = ?) desc nulls last, (id = ?) desc nulls last, created_at, id limit 1`,
    [
      refund.payment_id,
      RAZORPAY,
      requestId,
      refund.id,
      requestId,
      refund.amount,
      refund.status,
      refund.id,
      refund.id,
      requestId,
    ],
  )
  return found && refundById(sql, found.id, { lock: true })
}

async function complete(sql: Sql, row: RefundRow, refund: RazorpayRefund): Promise<Taken> {
  const held = row.status === "started"
  if (!held) await makeRoom(sql, row.paymentId, row.amountPaise)
  const added = await LedgerService.refunded(sql, {
    paymentId: row.paymentId,
    orderId: row.orderId,
    refundId: row.id,
    amountPaise: row.amountPaise,
    reference: refund.id,
    reason: row.reason,
    // Who agreed to it is in the request. The money was sent by the shop
    by: "system",
    occurredAt: new Date(refund.created_at * 1000),
    held,
  })
  // It is in the ledger already, as one made by hand: then only the part that was set aside is free again
  if (!added) {
    if (held) await LedgerService.releaseRefund(sql, row)
    await holdAgain(sql, row.paymentId)
  }
  await sql(
    `update refund_request set status = 'completed', done_at = now(), gateway_refund_id = ?, utr = coalesce(?, utr), next_try_at = null,
       last_error = null, updated_at = now() where id = ?`,
    [refund.id, refund.bank_reference, row.id],
  )
  return "completed"
}

async function takeForeign(
  sql: Sql,
  refund: RazorpayRefund,
  orderId: string | null,
): Promise<Taken> {
  if (refund.status !== "processed") return "nothing"
  const [known] = await sql("select 1 from money_ledger where type = 'refund' and reference = ?", [
    refund.id,
  ])
  if (known) return "nothing"
  await noteException(sql, {
    type: "refund_without_request",
    reference: refund.id,
    orderId,
    amountPaise: refund.amount,
  })
  await sql("savepoint foreign_refund")
  try {
    await makeRoom(sql, refund.payment_id, refund.amount)
    await LedgerService.refunded(sql, {
      paymentId: refund.payment_id,
      orderId,
      amountPaise: refund.amount,
      reference: refund.id,
      reason: "Made in Razorpay's dashboard",
      occurredAt: new Date(refund.created_at * 1000),
      held: false,
    })
  } catch (error) {
    // One of ours is set aside for the same money. Razorpay will refuse that one; the next check writes this row
    if (!(error instanceof TooMuchBack)) throw error
    await sql("rollback to savepoint foreign_refund")
  }
  return "foreign"
}

/** Every refund of a payment as it is now: after a webhook, or when somebody asks. Returns what was found, for the log. */
export async function syncRefunds(
  container: MedusaContainer,
  client: RazorpayClient,
  paymentId: string,
): Promise<string> {
  const [ours] = await sqlFrom(container)("select 1 from payment_balance where payment_id = ?", [
    paymentId,
  ])
  if (!ours) return "not_ours"
  const found = new Set<Taken>()
  for (const refund of await client.refundsOf(paymentId)) {
    found.add(await takeRefund(container, refund))
  }
  return `refunds: ${[...found].sort().join(", ") || "none"}`
}

/** The owner has sent it in Razorpay's dashboard, and says which one it is. Null for an unknown request. */
export async function markSentByHand(
  container: MedusaContainer,
  client: RazorpayClient,
  id: string,
  { refundId, by }: { refundId: string; by: string },
): Promise<RefundRow | null> {
  const sql = sqlFrom(container)
  const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
  const row = await refundById(sql, id)
  if (!row) return null
  if (row.status === "completed") {
    if (row.gatewayRefundId === refundId) return row
    throw refuse("This refund was completed before, with another id.")
  }
  if (!["approved", "started", "failed"].includes(row.status)) {
    throw refuse(`This refund is ${row.status}.`)
  }
  const refund = (await client.refundsOf(row.paymentId)).find((one) => one.id === refundId)
  if (!refund || refund.amount !== row.amountPaise) {
    throw refuse("Razorpay has no refund with this id and amount for this payment.")
  }
  await takeRefund(container, refund, { requestId: id })
  await sql("update refund_request set done_by = ? where id = ? and status = 'completed'", [by, id])
  return (await refundById(sql, id)) ?? null
}
