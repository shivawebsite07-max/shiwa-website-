/**
 * Asking for a refund, and agreeing to it or not (Task 7.2; PRD §11; AD-16; rule 4; ADR 0035). Nothing here sends money: that is `send.ts`.
 * The same `key` again gives the same request, so a double tap asks once.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { balanceOf } from "../ledger/service"
import { inTransaction, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { readSetting } from "../settings"
import { valueOfPieces, type Piece } from "./amount"
import {
  approvalFor,
  refuseApprover,
  type Approval,
  type RefundStatus,
  type RefundType,
} from "./rules"

export type RefundReason =
  | "duplicate_payment"
  | "paid_but_sold"
  | "paid_too_late"
  | "paid_coupon_used"
  | "order_cancelled"
  | "returned"
  | "undelivered"
  | "goodwill"

export type RefundRow = {
  id: string
  key: string
  type: RefundType
  reason: RefundReason
  provider: string
  paymentId: string
  orderId: string | null
  amountPaise: Paise
  computedPaise: Paise | null
  approval: Approval
  status: RefundStatus
  requestedBy: string | null
  approvedBy: string | null
  failures: number
  attempts: number
  gatewayRefundId: string | null
  /** Razorpay's refunds for this request that have failed */
  failedRefundIds: string[]
  sentAt: Date | null
  startedAt: Date | null
  pieces: Piece[]
}
const COLUMNS = `id, key, type, reason, provider, payment_id as "paymentId", order_id as "orderId", amount_paise::float8 as "amountPaise",
  computed_amount_paise::float8 as "computedPaise", approval, status, requested_by as "requestedBy", approved_by as "approvedBy", failures,
  attempts, gateway_refund_id as "gatewayRefundId", failed_refund_ids as "failedRefundIds", sent_at as "sentAt", started_at as "startedAt", pieces`

export async function refundById(
  sql: Sql,
  id: string,
  { lock = false } = {},
): Promise<RefundRow | undefined> {
  const [row] = await sql<RefundRow>(
    `select ${COLUMNS} from refund_request where id = ?${lock ? " for update" : ""}`,
    [id],
  )
  return row
}

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** Everything that was asked for on a payment or an order and wasn't refused */
const asked = async (sql: Sql, field: "payment_id" | "order_id", value: string): Promise<Paise> =>
  (
    await sql<{ paise: Paise }>(
      `select coalesce(sum(amount_paise), 0)::float8 as paise from refund_request where ${field} = ? and status <> 'rejected'`,
      [value],
    )
  )[0]?.paise ?? 0

export type NewRequest = {
  key: string
  type: RefundType
  reason: RefundReason
  provider: string
  paymentId: string
  orderId: string | null
  amountPaise: Paise
  /** What the shop worked out. Null: there is nothing to work out (goodwill) */
  computedPaise: Paise | null
  pieces?: readonly Piece[]
  note?: string | null
  /** Null: the shop itself */
  requestedBy: string | null
}

/** Writes the request down, in the caller's transaction. The database refuses more than was paid. */
export async function addRequest(
  sql: Sql,
  request: NewRequest,
): Promise<{ row: RefundRow; isNew: boolean }> {
  // One after the other for each payment, so two requests can't both see enough money
  await balanceOf(sql, request.paymentId, { lock: true })
  const [known] = await sql<RefundRow>(`select ${COLUMNS} from refund_request where key = ?`, [
    request.key,
  ])
  if (known) {
    const same =
      known.paymentId === request.paymentId &&
      known.amountPaise === request.amountPaise &&
      known.type === request.type
    if (!same) throw refuse("This key was used before, for another refund.")
    return { row: known, isNew: false }
  }
  const { refund_single_approver_limit_paise: limitPaise } = await readSetting(sql, "returns")
  const before = await asked(
    sql,
    request.orderId ? "order_id" : "payment_id",
    request.orderId ?? request.paymentId,
  )
  const approval = approvalFor(request.type, {
    orderSumPaise: before + request.amountPaise,
    limitPaise,
    ownAmount: request.computedPaise !== null && request.computedPaise !== request.amountPaise,
  })
  const ready = approval === "none"
  const id = letterId("rreq")
  await sql(
    `insert into refund_request (id, key, type, reason, provider, payment_id, order_id, amount_paise, computed_amount_paise, pieces, note,
       approval, status, requested_by, next_try_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?)`,
    [
      id,
      request.key,
      request.type,
      request.reason,
      request.provider,
      request.paymentId,
      request.orderId,
      assertPaise(request.amountPaise),
      request.computedPaise,
      JSON.stringify(request.pieces ?? []),
      request.note ?? null,
      approval,
      ready ? "approved" : "requested",
      request.requestedBy,
      ready ? new Date() : null,
    ],
  )
  return { row: (await refundById(sql, id)) as RefundRow, isNew: true }
}

/** What can still be asked back from a payment */
export async function leftToRefund(sql: Sql, paymentId: string): Promise<Paise> {
  const balance = await balanceOf(sql, paymentId, { lock: true })
  if (!balance) return 0
  // Money that went back without a request of ours counts too
  const [foreign] = await sql<{ paise: Paise }>(
    "select coalesce(sum(amount_paise), 0)::float8 as paise from money_ledger where type = 'refund' and payment_id = ? and refund_id is null",
    [paymentId],
  )
  return Math.max(
    0,
    balance.captured -
      balance.credited -
      (foreign?.paise ?? 0) -
      (await asked(sql, "payment_id", paymentId)),
  )
}

export type StaffRequest = {
  /** New for each refund */
  key: string
  orderId: string
  type: "partial" | "goodwill"
  /** `undelivered`: the parcel came back to us, and everything that was paid goes back */
  undelivered?: boolean | undefined
  pieces?: readonly Piece[] | undefined
  /** Only for goodwill, or when the owner wants another amount than the shop works out */
  amountPaise?: Paise | undefined
  note: string
}

/** A refund that somebody of the staff asks for: goodwill, or pieces that don't come back through a return. */
export async function requestByStaff(
  container: MedusaContainer,
  request: StaffRequest,
  { by, isOwner }: { by: string; isOwner: boolean },
): Promise<RefundRow> {
  const { row, isNew } = await inTransaction(container, async (sql) => {
    const [order] = await sql<{ snapshot: Snapshot; paymentId: string | null; status: string }>(
      `select a.snapshot, s.status, (select p.payment_id from gateway_payment p where p.order_id = s.order_id and p.outcome = 'accepted') as "paymentId"
       from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?`,
      [request.orderId],
    )
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order was not found")
    if (!order.paymentId) {
      throw refuse("This order wasn't paid online, so nothing can go back through Razorpay.")
    }
    if (request.undelivered && order.status !== "rto_received") {
      throw refuse("This parcel hasn't come back to us yet.")
    }
    const computed = await compute(sql, order.snapshot, order.paymentId, request)
    const amount = request.amountPaise ?? computed
    if (amount === null) throw wrong("Please enter the amount.")
    if (computed !== null && amount !== computed && !isOwner) {
      throw refuse("Only the owner can enter another amount than the shop works out.")
    }
    if (amount > (await leftToRefund(sql, order.paymentId)) && !(await known(sql, request.key))) {
      throw refuse("That is more than what is left of this payment.")
    }
    return addRequest(sql, {
      key: `staff-${request.key}`,
      type: request.type,
      reason: request.undelivered ? "undelivered" : "goodwill",
      provider: "razorpay",
      paymentId: order.paymentId,
      orderId: request.orderId,
      amountPaise: amount,
      computedPaise: computed,
      pieces: request.pieces ?? [],
      note: request.note,
      requestedBy: by,
    })
  })
  if (isNew) await askForApproval(container, row)
  return row
}

const known = async (sql: Sql, key: string): Promise<boolean> =>
  (await sql("select 1 from refund_request where key = ?", [`staff-${key}`])).length > 0

async function compute(
  sql: Sql,
  snapshot: Snapshot,
  paymentId: string,
  { undelivered, pieces, key }: StaffRequest,
): Promise<Paise | null> {
  if (undelivered) {
    const [again] = await sql<{ paise: Paise }>(
      "select computed_amount_paise::float8 as paise from refund_request where key = ?",
      [`staff-${key}`],
    )
    return again?.paise ?? leftToRefund(sql, paymentId)
  }
  if (!pieces?.length) return null
  return valueOfPieces(snapshot, pieces, await piecesBack(sql, paymentId, `staff-${key}`))
}

/** Pieces whose money was asked back before, without the request with this key */
export async function piecesBack(sql: Sql, paymentId: string, key: string): Promise<Piece[]> {
  const rows = await sql<{ pieces: Piece[] }>(
    "select pieces from refund_request where payment_id = ? and status <> 'rejected' and key <> ?",
    [paymentId, key],
  )
  return rows.flatMap(({ pieces }) => pieces)
}

/** Tells the owner that a refund waits. Without names: it is a chat message. */
export async function askForApproval(container: MedusaContainer, row: RefundRow): Promise<void> {
  if (row.status !== "requested") return
  const who = {
    none: "",
    one: "One person must approve it.",
    two: "Owner or partner must approve it, and not the one who asked for it.",
  }[row.approval]
  await alertOwner(container.resolve(ContainerRegistrationKeys.LOGGER), {
    severity: "info",
    key: `refund:asked:${row.id}`,
    title: `A refund of ${formatINR(row.amountPaise)} waits for approval`,
    details: `Refund ${row.id}, order ${row.orderId ?? "none"}. ${who}`,
  })
}

type Decision = { by: string; isOwner: boolean }

/** Null for an unknown one. Approving twice is the same as once. */
export const approveRefund = (container: MedusaContainer, id: string, { by, isOwner }: Decision) =>
  inTransaction(container, async (sql) => {
    const seen = await refundById(sql, id)
    if (!seen) return null
    // First the payment, as everywhere, so two people can't wait for each other
    await balanceOf(sql, seen.paymentId, { lock: true })
    const row = (await refundById(sql, id, { lock: true })) as RefundRow
    if (row.status !== "requested") {
      if (row.approvedBy === by && row.status !== "rejected") return row
      throw refuse(`This refund is already ${row.status}.`)
    }
    // Others may have been asked for since, and the limit counts them together
    const { refund_single_approver_limit_paise: limitPaise } = await readSetting(sql, "returns")
    const approval = approvalFor(row.type, {
      orderSumPaise: await asked(
        sql,
        row.orderId ? "order_id" : "payment_id",
        row.orderId ?? row.paymentId,
      ),
      limitPaise,
      ownAmount: row.computedPaise !== null && row.computedPaise !== row.amountPaise,
    })
    const no = refuseApprover(approval, { by, requestedBy: row.requestedBy, isOwner })
    if (no) throw refuse(no)
    await sql(
      `update refund_request set status = 'approved', approval = ?, approved_by = ?, approved_at = now(), next_try_at = now(), updated_at = now()
       where id = ?`,
      [approval, by, id],
    )
    return (await refundById(sql, id)) as RefundRow
  })

/** Refuses a request, or gives up one that Razorpay can't send. Not possible once money is on its way. Null for an unknown one. */
export const rejectRefund = (
  container: MedusaContainer,
  id: string,
  { by, reason }: { by: string; reason: string },
) =>
  inTransaction(container, async (sql) => {
    const row = await refundById(sql, id, { lock: true })
    if (!row) return null
    if (row.status === "rejected") return row
    if (!["requested", "failed"].includes(row.status)) {
      throw refuse(`This refund is already ${row.status}.`)
    }
    await sql(
      `update refund_request set status = 'rejected', rejected_by = ?, rejected_at = now(), reject_reason = ?, next_try_at = null, updated_at = now()
       where id = ?`,
      [by, reason, id],
    )
    return (await refundById(sql, id)) as RefundRow
  })

/** After "failed": once more, with the same key. Null for an unknown one. */
export const retryRefund = (container: MedusaContainer, id: string) =>
  inTransaction(container, async (sql) => {
    const row = await refundById(sql, id, { lock: true })
    if (!row) return null
    if (row.status !== "failed") throw refuse(`This refund is ${row.status}, not failed.`)
    await sql("update refund_request set next_try_at = now(), updated_at = now() where id = ?", [
      id,
    ])
    return row
  })

const SHOWN = `id, type, reason, note, payment_id, order_id, amount_paise::float8 as amount_paise,
  computed_amount_paise::float8 as computed_amount_paise, pieces, approval, status, requested_by, approved_by, approved_at, rejected_by,
  rejected_at, reject_reason, attempts, failures, next_try_at, started_at, done_at, done_by, gateway_refund_id, utr, last_error, created_at`

/** `open`: everything that isn't finished yet */
export const listRefunds = (
  sql: Sql,
  { status, order_id }: { status: RefundStatus | "open" | "all"; order_id?: string | undefined },
  page: { limit: number; offset: number },
) =>
  sql(
    `select ${SHOWN} from refund_request where (? in (status, 'all') or (? = 'open' and status not in ('completed', 'rejected')))
       and order_id is not distinct from coalesce(?, order_id) order by created_at desc, id limit ? offset ?`,
    [status, status, order_id ?? null, page.limit, page.offset],
  )

export const showRefund = async (sql: Sql, id: string) =>
  (await sql(`select ${SHOWN} from refund_request where id = ?`, [id]))[0] ?? null
