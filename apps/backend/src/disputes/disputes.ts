/**
 * Disputes (Task 7.5; PRD §11 "Chargebacks and payment disputes"; ADR 0038). A webhook only says "look at this dispute": how Razorpay shows it now
 * decides, so messages may come twice and in any order (rule 4). While a bank disputes a payment, that money is set aside: no refund can send it a
 * second time. The owner answers the bank in Razorpay's dashboard; the shop never does that by itself.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { balanceOf, leftOf, LedgerService } from "../ledger/service"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { razorpayFrom, type RazorpayClient, type RazorpayDispute } from "../lib/razorpay"
import { formatIstDateTime } from "../lib/time"
import { orderNumber } from "../orders/find-for-tracking"
import { recordRun, type Found } from "../reconciliation/runs"

export type DisputeStatus = RazorpayDispute["status"]
/** The bank hasn't decided yet */
const UNDECIDED: readonly DisputeStatus[] = ["open", "under_review"]
const inSql = (words: readonly string[]) => words.map((word) => `'${word}'`).join(", ")
const UNDECIDED_SQL = inSql(UNDECIDED)
/** The bank only asks so far, and a refund is one of the good answers (Razorpay's documentation, "Dispute states"). In the others it takes the money */
const ONLY_ASKED: readonly string[] = ["fraud", "retrieval"]

export type DisputeRow = {
  id: string
  disputeId: string
  paymentId: string
  orderId: string | null
  /** The order's number */
  number: number | null
  amountPaise: Paise
  currency: string
  phase: string
  reasonCode: string | null
  reason: string | null
  status: DisputeStatus
  respondBy: Date | null
  openedAt: Date
  heldPaise: Paise
  deductedPaise: Paise
  toldStatus: DisputeStatus | null
}
const SELECT = `select d.id, d.dispute_id as "disputeId", d.payment_id as "paymentId", d.order_id as "orderId", o.display_id as number,
  d.amount_paise::float8 as "amountPaise", d.currency, d.phase, d.reason_code as "reasonCode", d.reason, d.status, d.respond_by as "respondBy",
  d.opened_at as "openedAt", d.held_paise::float8 as "heldPaise", d.deducted_paise::float8 as "deductedPaise", d.told_status as "toldStatus"
  from payment_dispute d left join "order" o on o.id = d.order_id and not o.is_draft_order`

const rowOf = async (sql: Sql, disputeId: string): Promise<DisputeRow | undefined> =>
  (await sql<DisputeRow>(`${SELECT} where d.dispute_id = ?`, [disputeId]))[0]

/** Does a bank want this payment back at the moment? Then no money of it may be sent back. */
export const isDisputed = async (sql: Sql, paymentId: string): Promise<boolean> =>
  (
    await sql(
      `select 1 from payment_dispute where payment_id = ? and status in (${UNDECIDED_SQL}) and phase not in (${inSql(ONLY_ASKED)}) limit 1`,
      [paymentId],
    )
  ).length > 0

/** The same for everything that an order was paid with */
export const isOrderDisputed = async (sql: Sql, orderId: string): Promise<boolean> =>
  (
    await sql(
      `select 1 from payment_dispute d join payment_balance b on b.payment_id = d.payment_id
       where b.order_id = ? and d.status in (${UNDECIDED_SQL}) and d.phase not in (${inSql(ONLY_ASKED)}) limit 1`,
      [orderId],
    )
  ).length > 0

/** What the banks have taken back of a payment. It can't be refunded any more. */
export const takenByBank = async (sql: Sql, paymentId: string): Promise<Paise> =>
  (
    await sql<{ paise: Paise }>(
      "select coalesce(sum(deducted_paise), 0)::float8 as paise from payment_dispute where payment_id = ?",
      [paymentId],
    )
  )[0]?.paise ?? 0

/** Written next to a refund that waits */
export const WAITS_FOR_BANK = "The customer's bank disputes this payment"

/** Brings our books in line with one dispute as Razorpay shows it now, and tells the owner what is new. Returns what it is, for the log. */
export async function syncDispute(
  container: MedusaContainer,
  client: RazorpayClient,
  disputeId: string,
): Promise<string> {
  // One after the other, also the question to Razorpay: an older answer must not overwrite a newer one
  await container.resolve(Modules.LOCKING).execute(
    `dispute:${disputeId}`,
    async () => {
      const dispute = await client.dispute(disputeId)
      await inTransaction(container, (sql) => save(sql, dispute))
    },
    { timeout: 30 },
  )
  await tellOwner(container, disputeId)
  const row = await rowOf(sqlFrom(container), disputeId)
  return `dispute: ${row?.status}`
}

async function save(sql: Sql, dispute: RazorpayDispute): Promise<void> {
  // First the payment, then the dispute: the same order as for every refund
  const balance = await balanceOf(sql, dispute.payment_id, { lock: true })
  await sql(
    `insert into payment_dispute (id, dispute_id, payment_id, order_id, amount_paise, currency, phase, reason_code, reason, status, respond_by, opened_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (dispute_id) do update set amount_paise = excluded.amount_paise, phase = excluded.phase,
       reason_code = excluded.reason_code, reason = excluded.reason, status = excluded.status, respond_by = excluded.respond_by, updated_at = now()`,
    [
      letterId("pdis"),
      dispute.id,
      dispute.payment_id,
      balance?.orderId ?? null,
      dispute.amount,
      dispute.currency,
      dispute.phase,
      dispute.reason_code ?? null,
      dispute.reason_description?.slice(0, 200) ?? null,
      dispute.status,
      dispute.respond_by ? new Date(dispute.respond_by * 1000) : null,
      new Date(dispute.created_at * 1000),
    ],
  )
  const row = (await rowOf(sql, dispute.id)) as DisputeRow
  const undecided = UNDECIDED.includes(row.status)
  // Another currency can't be added up with ours. The owner hears of it all the same
  if (row.currency === "INR") {
    // Won: whatever was taken on the first day comes back
    await book(sql, row, row.status === "won" ? 0 : dispute.amount_deducted)
    await holdFor(sql, (await rowOf(sql, dispute.id)) as DisputeRow)
  }
  await sql(
    `update payment_dispute set ended_at = case when ? then null else coalesce(ended_at, now()) end where id = ?`,
    [undecided, row.id],
  )
  // Refunds of this payment have waited for the answer
  if (!undecided) {
    await sql(
      `update refund_request set next_try_at = now(), updated_at = now() where payment_id = ? and status = 'approved' and last_error = ?`,
      [row.paymentId, WAITS_FOR_BANK],
    )
  }
}

/** What Razorpay has taken from us, or given back, since we looked last */
async function book(sql: Sql, row: DisputeRow, deducted: Paise): Promise<void> {
  const difference = deducted - row.deductedPaise
  if (difference === 0) return
  const type = difference > 0 ? "dispute_debit" : "dispute_reversal"
  const [before] = await sql<{ count: number }>(
    "select count(*)::int as count from money_ledger where type = ? and split_part(reference, ':', 1) = ?",
    [type, row.disputeId],
  )
  await LedgerService.post(sql, {
    type,
    amountPaise: Math.abs(difference),
    orderId: row.orderId,
    paymentId: row.paymentId,
    // The same dispute can be lost, won back and lost again
    reference: before?.count ? `${row.disputeId}:${before.count + 1}` : row.disputeId,
    reason: row.reasonCode,
    occurredAt: new Date(),
  })
  await sql("update payment_dispute set deducted_paise = ? where id = ?", [deducted, row.id])
}

/** Sets aside what the bank wants back or has taken, as far as it is still there */
async function holdFor(sql: Sql, row: DisputeRow): Promise<void> {
  const balance = await balanceOf(sql, row.paymentId, { lock: true })
  if (!balance) return
  const isGone = row.status === "lost" || (row.status === "closed" && row.deductedPaise > 0)
  const isWaiting = UNDECIDED.includes(row.status) && !ONLY_ASKED.includes(row.phase)
  const wanted = isWaiting || isGone ? row.amountPaise : 0
  await setAside(sql, row, Math.min(wanted, row.heldPaise + leftOf(balance)))
}

const disputesOf = (sql: Sql, paymentId: string): Promise<DisputeRow[]> =>
  sql<DisputeRow>(
    `${SELECT} where d.payment_id = ? and d.currency = 'INR' order by d.opened_at, d.id`,
    [paymentId],
  )

/** A refund that was on its way has failed, so its money is free again. What a bank wants or has taken must not be sent in its place. */
export async function holdAgain(sql: Sql, paymentId: string): Promise<void> {
  for (const row of await disputesOf(sql, paymentId)) await holdFor(sql, row)
}

/** The other way round: a refund that Razorpay has already sent is a fact. The disputes let go of as much as it needs. */
export async function makeRoom(sql: Sql, paymentId: string, amountPaise: Paise): Promise<void> {
  const balance = await balanceOf(sql, paymentId, { lock: true })
  if (!balance) return
  let short = amountPaise - leftOf(balance)
  for (const row of await disputesOf(sql, paymentId)) {
    const less = Math.min(Math.max(short, 0), row.heldPaise)
    await setAside(sql, row, row.heldPaise - less)
    short -= less
  }
}

async function setAside(sql: Sql, row: DisputeRow, held: Paise): Promise<void> {
  const difference = held - row.heldPaise
  if (difference === 0) return
  const move = { paymentId: row.paymentId, amountPaise: Math.abs(difference) }
  if (difference > 0) await LedgerService.holdDispute(sql, move)
  else await LedgerService.releaseDispute(sql, move)
  await sql("update payment_dispute set held_paise = ? where id = ?", [held, row.id])
}

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
const nameOf = ({ number, paymentId }: DisputeRow): string =>
  number === null ? `payment ${paymentId}` : `order ${orderNumber(number)}`

/** First the alert, then the note that it was sent: if we stop in between, it comes twice rather than never */
async function tellOwner(container: MedusaContainer, disputeId: string): Promise<void> {
  const sql = sqlFrom(container)
  const row = await rowOf(sql, disputeId)
  if (!row || row.status === row.toldStatus) return
  const about = `Dispute ${disputeId}, ${nameOf(row)}`
  const amount = formatINR(row.amountPaise)
  const key = `dispute:${disputeId}:${row.status}`
  if (row.status === "open") {
    const balance = await balanceOf(sql, row.paymentId)
    const back = (balance?.refunded ?? 0) + (balance?.credited ?? 0) + (balance?.pending ?? 0)
    await alertOwner(loggerOf(container), {
      severity: "critical",
      key,
      title:
        row.toldStatus === "under_review"
          ? `The bank wants more proof for a disputed payment of ${amount}`
          : `A customer's bank disputes a payment of ${amount}`,
      details: `${about}. Reason: ${row.reason ?? row.reasonCode ?? "not given"}. ${
        row.respondBy
          ? `Answer before ${formatIstDateTime(row.respondBy)} in Razorpay's dashboard, under Disputes.`
          : "See Disputes in Razorpay's dashboard."
      }${back > 0 ? ` ${formatINR(back)} of this payment has gone back already: the proof of that refund is the answer.` : ""} ${
        ONLY_ASKED.includes(row.phase)
          ? "The bank only asks so far: you can prove the sale or refund it."
          : "Refunds of this payment wait until the bank has decided."
      } Runbook 10 says how to answer.`,
    })
  } else if (row.status === "lost") {
    await alertOwner(loggerOf(container), {
      severity: "critical",
      key,
      title: `A dispute was lost: ${formatINR(row.deductedPaise || row.amountPaise)}`,
      details: `${about}. The bank gives the money back to the customer. A refund that waits for this payment must not be sent as well: please refuse it.`,
    })
  } else if (row.status === "won" || row.status === "closed") {
    await alertOwner(loggerOf(container), {
      severity: "info",
      key,
      title:
        row.status === "won"
          ? `A dispute was won: ${amount} stays with the shop`
          : `A dispute over ${amount} is closed`,
      details: `${about}. Refunds that waited for it go on by themselves.`,
    })
  }
  await sql("update payment_dispute set told_status = ? where dispute_id = ? and status = ?", [
    row.status,
    disputeId,
    row.status,
  ])
}

const differs = (row: DisputeRow | undefined, one: RazorpayDispute): boolean =>
  !row ||
  row.status !== one.status ||
  row.status !== row.toldStatus ||
  row.deductedPaise !== (one.status === "won" ? 0 : one.amount_deducted) ||
  row.amountPaise !== one.amount ||
  row.phase !== one.phase ||
  Math.floor((row.respondBy?.getTime() ?? 0) / 1000) !== (one.respond_by ?? 0)

/** Every night: disputes whose message never came, or whose last news we have missed. */
export const checkDisputes = (container: MedusaContainer): Promise<Found | null> =>
  recordRun(container, "disputes", async () => {
    const client = razorpayFrom(process.env)
    if (!client) return { checked: 0, fixed: 0, mismatches: 0, details: { keys: "not set" } }
    const sql = sqlFrom(container)
    const listed = await client.disputes()
    const late: string[] = []
    for (const one of listed) {
      if (!differs(await rowOf(sql, one.id), one)) continue
      await syncDispute(container, client, one.id)
      late.push(one.id)
    }
    return {
      checked: listed.length,
      fixed: late.length,
      mismatches: 0,
      ...(late.length > 0 ? { details: { late } } : {}),
    }
  })

/** From so many days before the last day on, the owner hears of it every morning */
const REMIND_DAYS = 3
/** Every morning. Returns how many disputes still need an answer soon. */
export async function remindOfDisputes(
  container: MedusaContainer,
  now = new Date(),
): Promise<number> {
  const rows = await sqlFrom(container)<DisputeRow>(
    `${SELECT} where d.status = 'open' and d.respond_by < ?::timestamptz + make_interval(days => ?) order by d.respond_by`,
    [now, REMIND_DAYS],
  )
  for (const row of rows) {
    const respondBy = row.respondBy as Date
    const isLate = respondBy <= now
    await alertOwner(loggerOf(container), {
      severity: "critical",
      key: `dispute:due:${row.disputeId}:${now.toISOString().slice(0, 10)}`,
      title: isLate
        ? `The time to answer a dispute of ${formatINR(row.amountPaise)} is over`
        : `Please answer the bank: dispute of ${formatINR(row.amountPaise)}`,
      details: `Dispute ${row.disputeId}, ${nameOf(row)}. ${isLate ? "The last moment was" : "The last moment is"} ${formatIstDateTime(respondBy)}. Without an answer the money is lost. Runbook 10 says how.`,
    })
  }
  return rows.length
}

export async function listDisputes(
  sql: Sql,
  { state, order_id }: { state: "undecided" | "decided" | "all"; order_id?: string | undefined },
  page: { limit: number; offset: number },
) {
  const rows = await sql<DisputeRow>(
    `${SELECT} where (? = 'all' or (d.status in (${UNDECIDED_SQL})) = (? = 'undecided')) and d.order_id is not distinct from coalesce(?, d.order_id)
     order by d.opened_at desc, d.id limit ? offset ?`,
    [state, state, order_id ?? null, page.limit, page.offset],
  )
  return rows.map(show)
}

const show = (row: DisputeRow) => ({
  dispute_id: row.disputeId,
  payment_id: row.paymentId,
  order_id: row.orderId,
  number: row.number === null ? null : orderNumber(row.number),
  amount_paise: row.amountPaise,
  currency: row.currency,
  phase: row.phase,
  reason_code: row.reasonCode,
  reason: row.reason,
  status: row.status,
  respond_by: row.respondBy,
  opened_at: row.openedAt,
  deducted_paise: row.deductedPaise,
})
export type ShownDispute = ReturnType<typeof show>
