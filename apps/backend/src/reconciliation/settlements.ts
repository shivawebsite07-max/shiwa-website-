/**
 * What Razorpay has paid into our bank account, against our ledger (Task 7.5; PRD §10 "Ledger vs Razorpay settlement report", §11; ADR 0038). Every
 * night the lines of the days that are over are saved, and the fees go into the ledger. What doesn't match goes to the list of open points, for the
 * accountant. A line that was seen before changes nothing.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { noteException, type ExceptionType } from "../checkout/gateway-payments"
import { syncDispute } from "../disputes/disputes"
import { LedgerService } from "../ledger/service"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { RazorpayError, razorpayFrom, type RazorpayClient, type SettledItem } from "../lib/razorpay"
import { syncRefunds } from "../refunds/send"
import { recordRun, type Found } from "./runs"

const DAY = 24 * 60 * 60 * 1000
/** Days that are read again, in case a line was added late */
const AGAIN_DAYS = 2
/** The first run ever looks so far back */
const FIRST_DAYS = 7
/** Longer than any holiday of the banks: Razorpay pays within 2 or 3 working days */
const LATE_DAYS = 10

/** "2026-12-31", the day in India */
const dayOf = (date: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date)
const daysBefore = (day: string, days: number): string =>
  new Date(Date.parse(day) - days * DAY).toISOString().slice(0, 10)

/** Every day that is over and wasn't read yet, and a few before. A night that was missed is made up for. */
export function daysToRead(lastRead: string | null, now: Date): string[] {
  const yesterday = daysBefore(dayOf(now), 1)
  const from = daysBefore(lastRead ?? daysBefore(yesterday, FIRST_DAYS), AGAIN_DAYS - 1)
  const days: string[] = []
  for (let day = yesterday; day >= from; day = daysBefore(day, 1)) days.unshift(day)
  // The clock was set back: yesterday at least
  return days.length > 0 ? days : [yesterday]
}

type Problem = { type: ExceptionType; reference: string; amountPaise: Paise }

/** `live`: with test keys nothing is ever paid out, so nothing can be late */
export const checkSettlements = (
  container: MedusaContainer,
  now = new Date(),
  live = process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_") ?? false,
): Promise<Found | null> =>
  recordRun(container, "settlements", async () => {
    const client = razorpayFrom(process.env)
    if (!client) return { checked: 0, fixed: 0, mismatches: 0, details: { keys: "not set" } }
    const sql = sqlFrom(container)
    const [last] = await sql<{ day: string | null }>(
      "select max(details->>'to') as day from reconciliation_run where kind = 'settlements' and status = 'done'",
    )
    const days = daysToRead(last?.day ?? null, now)
    const seen = { lines: 0, added: 0, paidOut: 0 }
    const problems: Problem[] = []
    try {
      for (const day of days) {
        for (const item of await client.settledOn(day)) {
          // Razorpay lists it, but hasn't paid it out yet
          if (!item.settled) continue
          seen.lines += 1
          const found = await take(container, client, item)
          if (found === "known") continue
          seen.added += 1
          seen.paidOut += item.credit - item.debit
          problems.push(...found)
        }
      }
      if (live) problems.push(...(await notSettled(sql, now)))
    } finally {
      // Also when Razorpay stops answering halfway: the next run knows these lines already and says nothing about them
      if (problems.length > 0) await tellOwner(container, problems, days.at(-1) as string)
    }
    return {
      checked: seen.lines,
      fixed: seen.added,
      mismatches: problems.length,
      details: {
        from: days[0],
        to: days.at(-1),
        paid_out_paise: seen.paidOut,
        ...(problems.length > 0
          ? { problems: problems.map(({ type, reference }) => `${type}: ${reference}`) }
          : {}),
      },
    }
  })

async function take(
  container: MedusaContainer,
  client: RazorpayClient,
  item: SettledItem,
): Promise<Problem[] | "known"> {
  const sql = sqlFrom(container)
  if (await isKnown(sql, item)) return "known"
  // Its message never came: ask first, so that only a real difference is left over
  if (item.type === "refund" && item.payment_id && !(await inLedger(sql, "refund", item))) {
    await syncRefunds(container, client, item.payment_id)
  }
  if (item.dispute_id) await lookAt(container, client, item.dispute_id)
  return inTransaction(container, (tx) => save(tx, item))
}

/** Does Razorpay not know its own dispute, the line still counts: it then differs from our books */
async function lookAt(container: MedusaContainer, client: RazorpayClient, disputeId: string) {
  try {
    await syncDispute(container, client, disputeId)
  } catch (error) {
    if (!(error instanceof RazorpayError && error.kind === "refused")) throw error
  }
}

const isKnown = async (sql: Sql, { entity_id }: SettledItem): Promise<boolean> =>
  (await sql("select 1 from settlement_item where entity_id = ?", [entity_id])).length > 0

type InLedger = { orderId: string | null; amountPaise: Paise }
const inLedger = async (
  sql: Sql,
  type: "payment_captured" | "refund",
  { entity_id }: SettledItem,
): Promise<InLedger | undefined> =>
  (
    await sql<InLedger>(
      `select order_id as "orderId", amount_paise::float8 as "amountPaise" from money_ledger where type = ? and reference = ?`,
      [type, entity_id],
    )
  )[0]

async function save(sql: Sql, item: SettledItem): Promise<Problem[] | "known"> {
  const paymentId = item.type === "payment" ? item.entity_id : item.payment_id
  const added = await sql(
    `insert into settlement_item (id, entity_id, type, settlement_id, utr, settled_at, payment_id, dispute_id, amount_paise, credit_paise, debit_paise,
       fee_paise, fee_gst_paise) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (entity_id) do nothing returning id`,
    [
      letterId("sitm"),
      item.entity_id,
      item.type,
      item.settlement_id,
      item.settlement_utr,
      new Date(item.settled_at * 1000),
      paymentId,
      item.dispute_id,
      item.amount,
      item.credit,
      item.debit,
      item.fee,
      item.tax,
    ],
  )
  if (added.length === 0) return "known"
  const ours =
    item.type === "payment" || item.type === "refund"
      ? await inLedger(sql, item.type === "payment" ? "payment_captured" : "refund", item)
      : undefined
  await postFees(sql, item, paymentId, ours?.orderId ?? null)
  const type = await problemOf(sql, item, ours)
  if (item.type === "payment") await wasPaidOut(sql, item.entity_id)
  if (!type) return []
  const problem = { type, reference: item.entity_id, amountPaise: item.amount }
  await noteException(sql, { ...problem, orderId: ours?.orderId ?? null })
  return [problem]
}

/** Razorpay's `fee` contains the GST on it. A payment by UPI often costs nothing */
async function postFees(
  sql: Sql,
  item: SettledItem,
  paymentId: string | null,
  orderId: string | null,
): Promise<void> {
  const entry = {
    orderId,
    paymentId,
    reference: item.entity_id,
    correlationId: item.settlement_id,
    occurredAt: new Date(item.settled_at * 1000),
  }
  const fee = item.fee - item.tax
  if (fee > 0) await LedgerService.post(sql, { ...entry, type: "gateway_fee", amountPaise: fee })
  if (item.tax > 0) {
    await LedgerService.post(sql, { ...entry, type: "gateway_fee_gst", amountPaise: item.tax })
  }
}

/** What a person must look at, or null */
async function problemOf(
  sql: Sql,
  item: SettledItem,
  ours: InLedger | undefined,
): Promise<ExceptionType | null> {
  const paidOut = item.credit - item.debit
  if (item.type === "payment" || item.type === "refund") {
    // Not in our books, or paid in another way than we know
    if (!ours) return "settlement_unknown"
    const expected = (item.type === "payment" ? item.amount : -item.amount) - item.fee
    return ours.amountPaise === item.amount && paidOut === expected ? null : "settlement_differs"
  }
  if (item.dispute_id) {
    const [sums] = await sql<{ booked: Paise; paid: Paise }>(
      `select (select coalesce(sum(deducted_paise), 0) from payment_dispute where dispute_id = ?)::float8 as booked,
         (select coalesce(sum(debit_paise - credit_paise - fee_paise), 0) from settlement_item where dispute_id = ? and type = 'adjustment')::float8 as paid`,
      [item.dispute_id, item.dispute_id],
    )
    return sums?.booked === sums?.paid ? null : "settlement_differs"
  }
  // Razorpay has corrected something. Only a person can say what it is, and writes it into the ledger
  return "settlement_correction"
}

const wasPaidOut = (sql: Sql, paymentId: string) =>
  sql(
    `update checkout_exception set state = 'resolved', resolved_at = now(), resolved_by = 'system', note = 'It has been paid out since', updated_at = now()
     where type = 'payment_not_settled' and reference = ? and state = 'open'`,
    [paymentId],
  )

/** Money that customers have paid long ago and that never came to our bank. Each is named once. */
async function notSettled(sql: Sql, now: Date): Promise<Problem[]> {
  const rows = await sql<{ paymentId: string; orderId: string | null; amountPaise: Paise }>(
    `select l.payment_id as "paymentId", l.order_id as "orderId", l.amount_paise::float8 as "amountPaise" from money_ledger l
     where l.type = 'payment_captured' and l.occurred_at < ?::timestamptz - make_interval(days => ?)
       and not exists (select 1 from settlement_item i where i.entity_id = l.payment_id)
       and not exists (select 1 from checkout_exception e where e.type = 'payment_not_settled' and e.reference = l.payment_id)
     order by l.occurred_at, l.id limit 500`,
    [now, LATE_DAYS],
  )
  for (const { paymentId, orderId, amountPaise } of rows) {
    await noteException(sql, {
      type: "payment_not_settled",
      reference: paymentId,
      orderId,
      amountPaise,
    })
  }
  return rows.map(({ paymentId, amountPaise }) => ({
    type: "payment_not_settled" as const,
    reference: paymentId,
    amountPaise,
  }))
}

const WHAT: Partial<Record<ExceptionType, string>> = {
  settlement_unknown: "paid out by Razorpay, but not in the shop's books",
  settlement_differs: "paid out with another amount than the shop's books say",
  settlement_correction: "a correction by Razorpay",
  payment_not_settled: `paid by the customer more than ${LATE_DAYS} days ago, but not in our bank account`,
}
/** So many are named in the alert; all are in the list of open points */
const NAMED = 10

async function tellOwner(
  container: MedusaContainer,
  problems: readonly Problem[],
  day: string,
): Promise<void> {
  const lines = problems
    .slice(0, NAMED)
    .map(
      ({ type, reference, amountPaise }) =>
        `- ${formatINR(amountPaise)}, ${reference}: ${WHAT[type]}`,
    )
  const more = problems.length - lines.length
  await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
    severity: "warning",
    key: `settlements:${day}`,
    title: `Razorpay's payouts and the shop's books differ in ${problems.length} ${problems.length === 1 ? "point" : "points"}`,
    details: `${lines.join("\n")}${more > 0 ? `\nand ${more} more` : ""}\nThey are in the shop's list of open points. Please show it to the accountant. Runbook 11 says what each one means.`,
  })
}
