/** What the staff do with a return until it is checked (Task 7.4; RX-04, AD-06; ADR 0037). Every step is done once, however often it is tapped. */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { callName, contactOfOrder, tellCustomer } from "../checkout/tell"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import type { Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { OrderOpsService } from "../orders/order-ops"
import { listRefunds } from "../refunds/requests"
import { filesOf } from "./files"
import { packingOf } from "./packing"
import { returnNumber } from "./request"
import type { Outcome, ReturnReason } from "./rules"

export type ReturnStatus =
  "requested" | "approved" | "rejected" | "received" | "checked" | "settled"
export type Return = {
  id: string
  orderId: string
  number: number
  status: ReturnStatus
  atFault: boolean
  feePaise: Paise
  creditCustomerId: string | null
  checkedBy: string | null
  problem: "sold_out" | "refund_refused" | "pieces_paid_back" | null
  round: number
}
export const returnById = async (
  sql: Sql,
  id: string,
  { lock = false } = {},
): Promise<Return | undefined> =>
  (
    await sql<Return>(
      `select id, order_id as "orderId", number, status, at_fault as "atFault", fee_paise as "feePaise", credit_customer_id as "creditCustomerId",
         checked_by as "checkedBy", problem, round from return_request where id = ?${lock ? " for update" : ""}`,
      [id],
    )
  )[0]

export type ReturnedPiece = {
  id: string
  order_line_id: string
  reason: ReturnReason
  at_fault: boolean
  outcome: Outcome
  exchange_variant_id: string | null
  value_paise: Paise
  /** The round of the return in which its worth was asked for */
  round: number
  /** What of its worth has gone back in an earlier round */
  paid_paise: Paise
  result: "passed" | "failed" | null
}
export const piecesOf = (sql: Sql, returnId: string): Promise<ReturnedPiece[]> =>
  sql<ReturnedPiece>(
    `select id, order_line_id, reason, at_fault, outcome, exchange_variant_id, value_paise, round, paid_paise, result from return_piece
     where return_id = ? order by order_line_id, id`,
    [returnId],
  )

export const refuseStep = (message: string) =>
  new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/** Null for an unknown one. `false` from `work`: it was done before. */
async function step(
  container: MedusaContainer,
  id: string,
  work: (sql: Sql, found: Return) => Promise<boolean>,
): Promise<{ found: Return; done: boolean } | null> {
  return inTransaction(container, async (sql) => {
    const seen = await returnById(sql, id)
    if (!seen) return null
    // First the order, as everywhere, so two people can't wait for each other
    await sql("select 1 from order_ops where order_id = ? for update", [seen.orderId])
    const found = (await returnById(sql, id, { lock: true })) as Return
    return { found, done: await work(sql, found) }
  })
}

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

export async function approveReturn(container: MedusaContainer, id: string, by: string) {
  const result = await step(container, id, async (sql, { status, orderId }) => {
    if (status === "approved") return false
    if (status !== "requested") throw refuseStep(`This return is already ${status}.`)
    await sql(
      "update return_request set status = 'approved', decided_by = ?, decided_at = now(), updated_at = now() where id = ?",
      [by, id],
    )
    await OrderOpsService.transition(sql, orderId, "return_approved", {
      actor: { type: "user", id: by },
      reason: "Return approved",
    })
    return true
  })
  if (!result?.done) return result && true
  const { orderId, number } = result.found
  const contact = await contactOfOrder(sqlFrom(container), orderId)
  if (!contact) return true
  const request = returnNumber(contact.number, number)
  const pickup = await bookPickup(container, { id, orderId, request })
  await tellCustomer(container, contact, {
    event: "return.approved",
    template: "return_approved",
    params: { name: callName(contact.name), request, number: contact.number, pickup },
    key: `return-approved:${id}`,
    orderId,
  })
  return true
}

/**
 * Fetches the parcel from the customer. Until Shiprocket is connected, somebody of the staff books it by hand.
 * TODO(Task 9.3): book the reverse pickup and answer with its day.
 */
async function bookPickup(
  container: MedusaContainer,
  { id, request }: { id: string; orderId: string; request: string },
): Promise<string> {
  await alertOwner(loggerOf(container), {
    severity: "info",
    key: `return:pickup:${id}`,
    title: `Return ${request} is approved: please book its pickup`,
    details: "Book it in the courier's own page. When the parcel is here, tap Received.",
  })
  return "one of the next days"
}

export async function refuseReturn(
  container: MedusaContainer,
  id: string,
  { by, reason }: { by: string; reason: string },
) {
  const result = await step(container, id, async (sql, { status, orderId }) => {
    if (status === "rejected") return false
    if (status !== "requested" && status !== "approved") {
      throw refuseStep(`This return is already ${status}.`)
    }
    await sql(
      `update return_request set status = 'rejected', decided_by = ?, decided_at = now(), refuse_reason = ?, updated_at = now() where id = ?`,
      [by, reason, id],
    )
    await OrderOpsService.transition(sql, orderId, "return_rejected", {
      actor: { type: "user", id: by },
      reason: "Return refused",
    })
    return true
  })
  if (!result?.done) return result && true
  await tellResult(container, result.found, {
    key: `return-refused:${id}`,
    result: `we can't accept it: ${reason}`,
    next: "if you think this is wrong, please contact us",
  })
  return true
}

export const receiveReturn = async (container: MedusaContainer, id: string, by: string) =>
  (await step(container, id, async (sql, { status, orderId }) => {
    if (status === "received") return false
    if (status !== "approved") throw refuseStep(`This return is ${status}, not approved.`)
    await sql(
      "update return_request set status = 'received', received_by = ?, received_at = now(), updated_at = now() where id = ?",
      [by, id],
    )
    await OrderOpsService.transition(sql, orderId, "return_received", {
      actor: { type: "user", id: by },
      reason: "The parcel is here",
    })
    return true
  })) && true

/** Pieces that didn't pass are on their way back to the customer (T19) */
export async function noteSentBack(
  container: MedusaContainer,
  id: string,
  { by, note }: { by: string; note: string },
) {
  const result = await step(container, id, async (sql, { status }) => {
    const [row] = await sql<{ sent: boolean; failed: boolean }>(
      `select sent_back_at is not null as sent, exists (select 1 from return_piece where return_id = r.id and result = 'failed') as failed
       from return_request r where id = ?`,
      [id],
    )
    if (row?.sent) return false
    if (!row?.failed || !["checked", "settled"].includes(status)) {
      throw refuseStep("No piece of this return has to be sent back.")
    }
    await sql(
      "update return_request set sent_back_by = ?, sent_back_at = now(), sent_back_note = ?, updated_at = now() where id = ?",
      [by, note, id],
    )
    return true
  })
  if (!result?.done) return result && true
  await tellResult(container, result.found, {
    key: `return-sent-back:${id}`,
    result: "the piece that didn't pass our check is on its way back to you",
    next: `you will receive it in a few days. ${note}`,
  })
  return true
}

/** The third message of a return: what came out, and what happens now */
export async function tellResult(
  container: MedusaContainer,
  { orderId, number }: Pick<Return, "orderId" | "number">,
  {
    key,
    result,
    next,
    link = null,
  }: { key: string; result: string; next: string; link?: string | null },
): Promise<void> {
  const contact = await contactOfOrder(sqlFrom(container), orderId)
  if (!contact) return
  await tellCustomer(container, contact, {
    event: "return.result",
    template: "return_result",
    params: {
      name: callName(contact.name),
      request: returnNumber(contact.number, number),
      number: contact.number,
      result: result.slice(0, 400),
      next: next.slice(0, 400),
      link,
    },
    key,
    orderId,
  })
}

const LISTED = `r.id, r.order_id, o.display_id, r.number, r.status, r.at_fault, r.fee_paise, r.note, r.decided_by, r.decided_at, r.refuse_reason,
  r.received_by, r.received_at, r.checked_by, r.checked_at, r.problem, r.round, r.sent_back_by, r.sent_back_at, r.sent_back_note, r.settled_at, r.created_at,
  exists (select 1 from return_piece p where p.return_id = r.id and p.result = 'failed') and r.sent_back_at is null as to_send_back`
type Listed = { id: string; order_id: string; display_id: number | null; number: number }
const shown = <T extends Listed>({ display_id, number, ...row }: T) => ({
  ...row,
  number: returnNumber(display_id ?? 0, number),
})

/** `open`: somebody of the staff still has something to do or to wait for */
export async function listReturns(
  sql: Sql,
  {
    status,
    limit,
    offset,
  }: { status: ReturnStatus | "open" | "all"; limit: number; offset: number },
) {
  const where = `(? in (r.status, 'all') or (? = 'open' and (r.status not in ('rejected', 'settled') or (r.sent_back_at is null
    and exists (select 1 from return_piece p where p.return_id = r.id and p.result = 'failed')))))`
  const from = `from return_request r left join "order" o on o.id = r.order_id where ${where}`
  const rows = await sql<Listed>(
    `select ${LISTED} ${from} order by r.created_at, r.id limit ? offset ?`,
    [status, status, limit, offset],
  )
  const [all] = await sql<{ count: number }>(`select count(*)::int as count ${from}`, [
    status,
    status,
  ])
  return { returns: rows.map(shown), count: all?.count ?? 0 }
}

/** Everything the check needs on one page: the return, what was packed, and the photos of both. Null for an unknown one */
export async function readReturn(sql: Sql, id: string) {
  const [row] = await sql<Listed>(
    `select ${LISTED} from return_request r left join "order" o on o.id = r.order_id where r.id = ?`,
    [id],
  )
  if (!row) return null
  const [pieces, files, packing, refunds, [exchange], [order]] = await Promise.all([
    sql<{ order_line_id: string }>(
      `select id, order_line_id, reason, at_fault, outcome, exchange_variant_id, value_paise, round, paid_paise, result, problems, tag_seen, weight_dg, photos_match,
         check_note, restock, restocked_at from return_piece where return_id = ? order by order_line_id, id`,
      [id],
    ),
    filesOf(sql, { returnId: id }),
    packingOf(sql, row.order_id),
    listRefunds(sql, { status: "all", return_id: id }, { limit: 50, offset: 0 }),
    sql(
      "select status, cart_id, credit_paise, expires_at, order_id from return_exchange where return_id = ? order by status = 'open' desc, round desc limit 1",
      [id],
    ),
    sql<{ snapshot: Snapshot }>(
      "select a.snapshot from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?",
      [row.order_id],
    ),
  ])
  const titleOf = (lineId: string) =>
    order?.snapshot.lines.find(({ order_line_id }) => order_line_id === lineId)?.title ?? null
  return {
    ...shown(row),
    pieces: pieces.map((piece) => ({ ...piece, title: titleOf(piece.order_line_id) })),
    files,
    packing,
    refunds,
    exchange: exchange ?? null,
  }
}
