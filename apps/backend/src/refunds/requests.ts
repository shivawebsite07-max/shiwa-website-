/**
 * Asking for a refund, and agreeing to it or not (Task 7.2; PRD §11; AD-16; rule 4; ADR 0035). Nothing here sends money: that is `send.ts`.
 * The same `key` again gives the same request, so a double tap asks once.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { isDisputed, takenByBank, WAITS_FOR_BANK } from "../disputes/disputes"
import { balanceOf, LedgerService, TooMuchBack } from "../ledger/service"
import { creditEnds, isCash, isCredit } from "../ledger/types"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { assertPaise, formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { readSetting } from "../settings"
import { valueOfPieces, type Piece } from "./amount"
import {
  approvalFor,
  refuseApprover,
  type Approval,
  strictest,
  type RefundStatus,
  type RefundType,
  type RefundWay,
} from "./rules"

export type RefundReason =
  | "duplicate_payment"
  | "paid_but_sold"
  | "paid_too_late"
  | "paid_coupon_used"
  | "paid_credit_used"
  | "order_cancelled"
  | "returned"
  | "undelivered"
  | "goodwill"

/** Who has the money. It follows from the id of the payment (src/ledger/types.ts) */
export type Provider = "razorpay" | "cash" | "store_credit"
export const providerOf = (paymentId: string): Provider =>
  isCredit(paymentId) ? "store_credit" : isCash(paymentId) ? "cash" : "razorpay"

export type RefundRow = {
  id: string
  key: string
  type: RefundType
  reason: RefundReason
  provider: Provider
  /** Null: the customer of a cash order hasn't chosen yet */
  way: RefundWay | null
  /** The other part of the same refund, for an order that was paid in two ways */
  partOf: string | null
  creditCustomerId: string | null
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
const COLUMNS = `id, key, type, reason, provider, way, part_of as "partOf", credit_customer_id as "creditCustomerId", payment_id as "paymentId", order_id as "orderId", amount_paise::float8 as "amountPaise",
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
  paymentId: string
  orderId: string | null
  amountPaise: Paise
  /** Whose store credit it becomes, instead of going back the way it was paid (Task 7.4: the customer's choice for a return) */
  creditTo?: string | null
  /** What the shop worked out. Null: there is nothing to work out (goodwill) */
  computedPaise: Paise | null
  pieces?: readonly Piece[]
  note?: string | null
  /** Null: the shop itself */
  requestedBy: string | null
}
/** For a part of a refund: the first one, and what the whole refund needs */
type PartOf = { partOf: string | null; approval: Approval }

/** Writes the request down, in the caller's transaction. The database refuses more than was paid. */
export async function addRequest(
  sql: Sql,
  request: NewRequest,
  part?: PartOf,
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
  const approval =
    part?.approval ??
    (await neededApproval(sql, {
      ...request,
      ownAmount: request.computedPaise !== null && request.computedPaise !== request.amountPaise,
    }))
  const provider = providerOf(request.paymentId)
  const creditTo =
    provider === "store_credit"
      ? await creditUserOf(sql, request.paymentId)
      : (request.creditTo ?? null)
  const way = creditTo ? "store_credit" : provider === "razorpay" ? "original" : null
  const ready = approval === "none"
  const id = letterId("rreq")
  await sql(
    `insert into refund_request (id, key, type, reason, provider, way, part_of, credit_customer_id, payment_id, order_id, amount_paise,
       computed_amount_paise, pieces, note, approval, status, requested_by, next_try_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?)`,
    [
      id,
      request.key,
      request.type,
      request.reason,
      provider,
      way,
      part?.partOf ?? null,
      creditTo,
      request.paymentId,
      request.orderId,
      assertPaise(request.amountPaise),
      request.computedPaise,
      JSON.stringify(request.pieces ?? []),
      request.note ?? null,
      approval,
      ready ? "approved" : "requested",
      request.requestedBy,
      ready && way === "original" ? new Date() : null,
    ],
  )
  const row = (await refundById(sql, id)) as RefundRow
  return { row: ready ? await settleCredit(sql, row) : row, isNew: true }
}

const neededApproval = async (
  sql: Sql,
  {
    type,
    orderId,
    paymentId,
    amountPaise,
    ownAmount,
  }: Pick<NewRequest, "type" | "orderId" | "paymentId" | "amountPaise"> & { ownAmount: boolean },
): Promise<Approval> => {
  const { refund_single_approver_limit_paise: limitPaise } = await readSetting(sql, "returns")
  const before = await asked(sql, orderId ? "order_id" : "payment_id", orderId ?? paymentId)
  return approvalFor(type, { orderSumPaise: before + amountPaise, limitPaise, ownAmount })
}

/** Whose credit has paid this order */
async function creditUserOf(sql: Sql, paymentId: string): Promise<string> {
  const [row] = await sql<{ id: string }>(
    "select customer_id as id from money_ledger where type = 'store_credit_used' and payment_id = ?",
    [paymentId],
  )
  if (!row) throw new Error(`${paymentId} isn't in the ledger`)
  return row.id
}

/** Store credit needs no bank: once it is approved, the customer has it. Other refunds stay as they are. */
export async function settleCredit(sql: Sql, row: RefundRow): Promise<RefundRow> {
  if (row.status !== "approved" || row.way !== "store_credit" || !row.creditCustomerId) return row
  if (await isDisputed(sql, row.paymentId)) {
    throw refuse(`${WAITS_FOR_BANK}. Please wait until the bank has decided (runbook 10).`)
  }
  const { store_credit_valid_days } = await readSetting(sql, "returns")
  const now = new Date()
  try {
    await LedgerService.issueCredit(sql, {
      customerId: row.creditCustomerId,
      paymentId: row.paymentId,
      orderId: row.orderId,
      refundId: row.id,
      amountPaise: row.amountPaise,
      reference: row.id,
      reason: row.reason,
      occurredAt: now,
      expiresAt: creditEnds(store_credit_valid_days, now),
    })
  } catch (error) {
    if (error instanceof TooMuchBack) throw refuse("There isn't enough left of this payment.")
    throw error
  }
  await sql(
    "update refund_request set status = 'completed', done_at = now(), next_try_at = null, updated_at = now() where id = ?",
    [row.id],
  )
  return (await refundById(sql, row.id)) as RefundRow
}

type Part = { paymentId: string; leftPaise: Paise }
/** What the order was paid with, and how much of it can still go back. Store credit first: that is how a refund is shared out (ADR 0036). */
async function partsOf(sql: Sql, orderId: string): Promise<Part[]> {
  const rows = await sql<{ paymentId: string }>(
    `select b.payment_id as "paymentId" from payment_balance b where b.order_id = ? and (b.payment_id like 'credit:%' or b.payment_id like 'cod:%'
       or exists (select 1 from gateway_payment p where p.payment_id = b.payment_id and p.outcome = 'accepted'))
     order by b.payment_id like 'credit:%' desc, b.payment_id`,
    [orderId],
  )
  const parts: Part[] = []
  for (const { paymentId } of rows) {
    parts.push({ paymentId, leftPaise: await leftToRefund(sql, paymentId) })
  }
  return parts
}

export type OrderRefund = Omit<NewRequest, "paymentId" | "orderId"> & { orderId: string }

/**
 * A refund for an order, whatever it was paid with. Was it paid in two ways, it becomes two requests that are approved together: first the store
 * credit comes back as credit, the rest goes back as money. Returns the first of them.
 */
export async function addOrderRefund(
  sql: Sql,
  request: OrderRefund,
): Promise<{ row: RefundRow; isNew: boolean }> {
  // One after the other for each order: `partsOf` locks its payments
  const parts = await partsOf(sql, request.orderId)
  const [known] = await sql<RefundRow>(`select ${COLUMNS} from refund_request where key = ?`, [
    request.key,
  ])
  if (known) {
    const [all] = await sql<{ paise: Paise }>(
      "select sum(amount_paise)::float8 as paise from refund_request where id = ? or part_of = ?",
      [known.id, known.id],
    )
    if (
      all?.paise !== request.amountPaise ||
      known.type !== request.type ||
      known.orderId !== request.orderId
    ) {
      throw refuse("This key was used before, for another refund.")
    }
    return { row: known, isNew: false }
  }
  let open = request.amountPaise
  const shares = parts.flatMap(({ paymentId, leftPaise }) => {
    const amountPaise = Math.min(open, leftPaise)
    open -= amountPaise
    return amountPaise > 0 ? [{ paymentId, amountPaise }] : []
  })
  if (open > 0) throw refuse("That is more than what is left of this payment.")
  const own = request.computedPaise !== null && request.computedPaise !== request.amountPaise
  const [first, ...others] = shares
  if (!first) throw wrong("Please enter the amount.")
  const approval = await neededApproval(sql, {
    ...request,
    ...first,
    amountPaise: request.amountPaise,
    ownAmount: own,
  })
  // Which part of the amount the shop worked out can't be said for each share, so a share says itself what it is
  const worked = (paise: Paise) => (own || request.computedPaise === null ? null : paise)
  const one = await addRequest(
    sql,
    {
      ...request,
      ...first,
      computedPaise: own ? request.computedPaise : worked(first.amountPaise),
    },
    { partOf: null, approval },
  )
  for (const [index, share] of others.entries()) {
    const more = { ...share, computedPaise: worked(share.amountPaise), pieces: [] }
    await addRequest(
      sql,
      { ...request, ...more, key: `${request.key}-${index + 2}` },
      { partOf: one.row.id, approval },
    )
  }
  return one
}

/** What can still be asked back from a payment */
export async function leftToRefund(sql: Sql, paymentId: string): Promise<Paise> {
  const balance = await balanceOf(sql, paymentId, { lock: true })
  if (!balance) return 0
  // Money that went back without a request of ours counts too. What has a request is counted there, also when it became store credit
  const [foreign] = await sql<{ paise: Paise }>(
    `select coalesce(sum(amount_paise), 0)::float8 as paise from money_ledger
     where type in ('refund', 'store_credit_issued') and payment_id = ? and refund_id is null`,
    [paymentId],
  )
  return Math.max(
    0,
    balance.captured -
      (foreign?.paise ?? 0) -
      (await takenByBank(sql, paymentId)) -
      (await asked(sql, "payment_id", paymentId)),
  )
}

/** What can still be asked back for an order, however it was paid */
export const leftOfOrder = async (sql: Sql, orderId: string): Promise<Paise> =>
  (await partsOf(sql, orderId)).reduce((sum, { leftPaise }) => sum + leftPaise, 0)

export type CancelledLeft = { orderId: string; paymentId: string; leftPaise: Paise }
/**
 * Cancelled orders where money is left that nobody has asked back: a bank has disputed the payment and we have won, or another refund was given up.
 * What a person has refused with a reason isn't listed.
 */
export async function leftOfCancelled(sql: Sql): Promise<CancelledLeft[]> {
  const rows = await sql<Omit<CancelledLeft, "leftPaise">>(
    `select b.order_id as "orderId", b.payment_id as "paymentId" from payment_balance b join order_ops s on s.order_id = b.order_id
     where s.status = 'cancelled' and b.captured_paise > b.refunded_paise + b.credited_paise + b.refund_pending_paise
       and not exists (select 1 from payment_dispute d where d.payment_id = b.payment_id and d.ended_at is null)
       and not exists (select 1 from refund_request r where r.payment_id = b.payment_id and r.status = 'rejected' and r.type like 'auto\\_%')
     order by b.order_id, b.payment_id`,
  )
  const left: CancelledLeft[] = []
  for (const row of rows) {
    const leftPaise = await leftToRefund(sql, row.paymentId)
    if (leftPaise > 0) left.push({ ...row, leftPaise })
  }
  return left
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
  /** The customer wants store credit instead, for example because their bank account is closed */
  asCredit?: boolean | undefined
  note: string
}

/** A refund that somebody of the staff asks for: goodwill, or pieces that don't come back through a return. */
export async function requestByStaff(
  container: MedusaContainer,
  request: StaffRequest,
  { by, isOwner }: { by: string; isOwner: boolean },
): Promise<RefundRow> {
  const { row, isNew } = await inTransaction(container, async (sql) => {
    const [order] = await sql<{ snapshot: Snapshot; status: string }>(
      // One after the other for each order, so two people can't ask for the same piece
      `select a.snapshot, s.status from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ? for update of s`,
      [request.orderId],
    )
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order was not found")
    if (request.undelivered && order.status !== "rto_received") {
      throw refuse("This parcel hasn't come back to us yet.")
    }
    const [paid] = await sql("select 1 from payment_balance where order_id = ?", [request.orderId])
    if (!paid) throw refuse("Nothing has been paid for this order yet, so nothing can go back.")
    const computed = await compute(sql, order.snapshot, request)
    const amount = request.amountPaise ?? computed
    if (amount === null) throw wrong("Please enter the amount.")
    if (computed !== null && amount !== computed && !isOwner) {
      throw refuse("Only the owner can enter another amount than the shop works out.")
    }
    return addOrderRefund(sql, {
      key: `staff-${request.key}`,
      type: request.type,
      reason: request.undelivered ? "undelivered" : "goodwill",
      orderId: request.orderId,
      amountPaise: amount,
      computedPaise: computed,
      pieces: request.pieces ?? [],
      creditTo: request.asCredit ? await accountOfOrder(sql, request.orderId) : null,
      note: request.note,
      requestedBy: by,
    })
  })
  if (isNew) await askForApproval(container, row)
  return row
}

async function compute(
  sql: Sql,
  snapshot: Snapshot,
  { orderId, undelivered, pieces, key }: StaffRequest,
): Promise<Paise | null> {
  if (undelivered) {
    const [again] = await sql<{ paise: Paise | null }>(
      `select sum(amount_paise)::float8 as paise from refund_request r where key = ? or part_of = (select id from refund_request where key = ?)`,
      [`staff-${key}`, `staff-${key}`],
    )
    if (again?.paise) return again.paise
    return leftOfOrder(sql, orderId)
  }
  if (!pieces?.length) return null
  const [returning] = await sql(
    `select 1 from return_piece p join return_request r on r.id = p.return_id
     where p.order_id = ? and p.order_line_id = any(?) and r.status not in ('rejected', 'settled') limit 1`,
    [orderId, pieces.map(({ order_line_id }) => order_line_id)],
  )
  if (returning) {
    throw refuse("This piece is in a return that isn't finished. Please decide it there.")
  }
  return valueOfPieces(snapshot, pieces, await piecesBack(sql, orderId, `staff-${key}`))
}

/** Store credit belongs to an account, so a guest's order has nobody to give it to */
export async function accountOfOrder(sql: Sql, orderId: string): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `select c.id from "order" o join customer c on c.id = o.customer_id and c.has_account and c.deleted_at is null where o.id = ?`,
    [orderId],
  )
  if (!row) throw refuse("This order has no account, so it can't have store credit.")
  return row.id
}

/** Pieces whose money was asked back before, without the requests whose key starts like this */
export async function piecesBack(sql: Sql, orderId: string, without?: string): Promise<Piece[]> {
  const rows = await sql<{ pieces: Piece[] }>(
    "select pieces from refund_request where order_id = ? and status <> 'rejected' and not coalesce(starts_with(key, ?), false)",
    [orderId, without ?? null],
  )
  return rows.flatMap(({ pieces }) => pieces)
}

/** Other refunds of the order that somebody still has to decide: refused, they leave more for this one */
export const hasUndecided = async (sql: Sql, orderId: string, without: string): Promise<boolean> =>
  (
    await sql(
      "select 1 from refund_request where order_id = ? and status in ('requested', 'failed') and not starts_with(key, ?) limit 1",
      [orderId, without],
    )
  ).length > 0

/** Tells the owner that a refund waits. Without names: it is a chat message. */
export async function askForApproval(container: MedusaContainer, row: RefundRow): Promise<void> {
  if (row.status !== "requested") return
  const [whole] = await sqlFrom(container)<{ paise: Paise }>(
    "select sum(amount_paise)::float8 as paise from refund_request where id = ? or part_of = ?",
    [row.id, row.id],
  )
  const who = {
    none: "",
    one: "One person must approve it.",
    two: "Owner or partner must approve it, and not the one who asked for it.",
  }[row.approval]
  await alertOwner(container.resolve(ContainerRegistrationKeys.LOGGER), {
    severity: "info",
    key: `refund:asked:${row.id}`,
    title: `A refund of ${formatINR(whole?.paise ?? row.amountPaise)} waits for approval`,
    details: `Refund ${row.id}, order ${row.orderId ?? "none"}. ${who}`,
  })
}

type Decision = { by: string; isOwner: boolean }

/** Both parts of an order that was paid in two ways are decided together, with the first one */
const onlyFirst = (row: RefundRow) => {
  if (row.partOf) throw refuse(`This is a part of refund ${row.partOf}. Please decide that one.`)
}
const otherParts = (sql: Sql, id: string) =>
  sql<{ id: string }>("select id from refund_request where part_of = ? order by id", [id])

/** Null for an unknown one. Approving twice is the same as once. Store credit is there at once, money is sent by the minute job. */
export const approveRefund = (container: MedusaContainer, id: string, { by, isOwner }: Decision) =>
  inTransaction(container, async (sql) => {
    const seen = await refundById(sql, id)
    if (!seen) return null
    onlyFirst(seen)
    // First the payments, as everywhere, so two people can't wait for each other
    if (seen.orderId) await partsOf(sql, seen.orderId)
    await balanceOf(sql, seen.paymentId, { lock: true })
    const row = (await refundById(sql, id, { lock: true })) as RefundRow
    if (row.status !== "requested") {
      if (row.approvedBy === by && row.status !== "rejected") return row
      throw refuse(`This refund is already ${row.status}.`)
    }
    // Others may have been asked for since, and the limit counts them together. It never becomes less strict
    const now = await neededApproval(sql, {
      ...row,
      amountPaise: 0,
      ownAmount: row.computedPaise !== null && row.computedPaise !== row.amountPaise,
    })
    const approval = strictest(row.approval, now)
    const no = refuseApprover(approval, { by, requestedBy: row.requestedBy, isOwner })
    if (no) throw refuse(no)
    for (const part of [row, ...(await otherParts(sql, id))]) {
      await sql(
        `update refund_request set status = 'approved', approval = ?, approved_by = ?, approved_at = now(),
           next_try_at = case when way = 'original' then now() end, updated_at = now() where id = ?`,
        [approval, by, part.id],
      )
      await settleCredit(sql, (await refundById(sql, part.id)) as RefundRow)
    }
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
    if (row.status === "requested") onlyFirst(row)
    const parts = row.status === "requested" ? await otherParts(sql, id) : []
    for (const part of [row, ...parts]) {
      await sql(
        `update refund_request set status = 'rejected', rejected_by = ?, rejected_at = now(), reject_reason = ?, next_try_at = null, updated_at = now()
         where id = ?`,
        [by, reason, part.id],
      )
    }
    return (await refundById(sql, id)) as RefundRow
  })

/** The order was cancelled, and everything goes back: what still waits for an approval is part of that. In the caller's transaction. */
export async function rejectWaiting(
  sql: Sql,
  orderId: string,
  { by, reason }: { by: string; reason: string },
): Promise<void> {
  // First the payments, as everywhere
  await partsOf(sql, orderId)
  await sql(
    `update refund_request set status = 'rejected', rejected_by = ?, rejected_at = now(), reject_reason = ?, next_try_at = null, updated_at = now()
     where order_id = ? and status = 'requested'`,
    [by, reason, orderId],
  )
}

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

const SHOWN = `id, type, reason, note, provider, way, part_of, payment_id, order_id, amount_paise::float8 as amount_paise,
  computed_amount_paise::float8 as computed_amount_paise, pieces, approval, status, requested_by, approved_by, approved_at, rejected_by,
  rejected_at, reject_reason, case when key like 'return-%' then split_part(key, '-', 2) end as return_id, attempts, failures, next_try_at, started_at, done_at, done_by, gateway_refund_id, utr, last_error, payout_checked_by, payout_checked_at, created_at`

/** `open`: everything that isn't finished yet */
export const listRefunds = (
  sql: Sql,
  {
    status,
    order_id,
    return_id,
  }: {
    status: RefundStatus | "open" | "all"
    order_id?: string | undefined
    return_id?: string | undefined
  },
  page: { limit: number; offset: number },
) =>
  sql(
    `select ${SHOWN} from refund_request where (? in (status, 'all') or (? = 'open' and status not in ('completed', 'rejected')))
       and order_id is not distinct from coalesce(?, order_id) and (?::text is null or key like 'return-' || ? || '-%') order by created_at desc, id limit ? offset ?`,
    [
      status,
      status,
      order_id ?? null,
      return_id ?? null,
      return_id ?? null,
      page.limit,
      page.offset,
    ],
  )

export const showRefund = async (sql: Sql, id: string) =>
  (await sql(`select ${SHOWN} from refund_request where id = ?`, [id]))[0] ?? null
