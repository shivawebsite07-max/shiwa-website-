/**
 * The customer asks to send something back (Task 7.4; RX-01 to RX-03; Flow E; T18; ADR 0037). What is possible is decided here and never by the
 * browser: the days, the reasons, what they can get for it, the fee, and what each piece is worth.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { Refusal } from "../checkout/refusal"
import type { Snapshot } from "../checkout/snapshot"
import { callName, contactOfOrder, tellCustomer } from "../checkout/tell"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import { formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { orderNumber } from "../orders/find-for-tracking"
import { MOVES, type OrderStatus } from "../orders/moves"
import { OrderOpsService } from "../orders/order-ops"
import { valueOfPieces, type Piece } from "../refunds/amount"
import { piecesBack } from "../refunds/requests"
import { readSetting } from "../settings"
import { findPieces } from "../shipping/parcel"
import { filesOf, keepFiles, lookAtFiles } from "./files"
import {
  pickupFee,
  RETURN_REASONS,
  ruleFor,
  TOO_LATE,
  windowOf,
  type Outcome,
  type ReturnReason,
  type Window,
} from "./rules"

export const returnNumber = (order: number | string, number: number): string =>
  `${typeof order === "number" ? orderNumber(order) : order}-R${number}`

type Line = Snapshot["lines"][number]
export type ReturnableOrder = {
  orderId: string
  status: OrderStatus
  snapshot: Snapshot
  /** Null: not delivered yet */
  window: Window | null
  lines: { line: Line; returnable: boolean; made_for_you: boolean; left: number }[]
  /** One return after the other */
  open: boolean
  count: number
  /** Pieces whose money went back without a return */
  paidBack: number
}

/** Null for an unknown order */
export async function returnableOrder(
  sql: Sql,
  orderId: string,
  now = new Date(),
): Promise<ReturnableOrder | null> {
  const [order] = await sql<{ status: OrderStatus; snapshot: Snapshot; delivered_at: Date | null }>(
    `select s.status, a.snapshot, (select max(h.created_at) from order_ops_history h where h.order_id = s.order_id and h.to_status = 'delivered') as delivered_at
     from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ? and s.placed_at is not null`,
    [orderId],
  )
  if (!order) return null
  const { snapshot } = order
  const [settings, packed, back, products, returns] = await Promise.all([
    readSetting(sql, "returns"),
    sql<{ id: string; count: number }>(
      "select order_line_id as id, count(*)::int as count from packed_piece where order_id = ? group by 1",
      [orderId],
    ),
    // Pieces that were refused or didn't pass can be asked for again; so can none that the shop has paid back in another way
    sql<{ id: string; count: number }>(
      `select p.order_line_id as id, count(*)::int as count from return_piece p join return_request r on r.id = p.return_id
       where p.order_id = ? and r.status <> 'rejected' and p.result is distinct from 'failed' group by 1`,
      [orderId],
    ),
    // For orders from before the switch was kept with the order
    sql<{ id: string; returnable: boolean }>(
      "select product_id as id, returnable from jewellery_product_details where product_id = any(?) and deleted_at is null",
      [snapshot.lines.flatMap(({ details }) => details.product_id ?? [])],
    ),
    sql<{ status: string }>("select status from return_request where order_id = ?", [orderId]),
  ])
  const count = (list: { id: string; count: number }[], id: string) =>
    list.find((one) => one.id === id)?.count ?? 0
  const paidBack = await paidBackOtherwise(sql, orderId)
  return {
    orderId,
    status: order.status,
    snapshot,
    window: order.delivered_at && windowOf(order.delivered_at, settings, now),
    lines: snapshot.lines.map((line) => ({
      line,
      returnable:
        line.details.returnable ??
        products.find(({ id }) => id === line.details.product_id)?.returnable ??
        true,
      made_for_you: line.backorder,
      left: Math.max(
        0,
        count(packed, line.order_line_id) -
          count(back, line.order_line_id) -
          count(paidBack, line.order_line_id),
      ),
    })),
    open: returns.some(({ status }) => !["rejected", "settled"].includes(status)),
    count: returns.length,
    paidBack: countAll(paidBack),
  }
}

const countAll = (list: readonly { count: number }[]) =>
  list.reduce((sum, { count }) => sum + count, 0)

/** Pieces whose money went back without a return, for example by a refund of the staff */
async function paidBackOtherwise(sql: Sql, orderId: string) {
  const rows = await sql<{ pieces: Piece[] }>(
    "select pieces from refund_request where order_id = ? and status <> 'rejected' and type <> 'return_qc_passed'",
    [orderId],
  )
  return rows.flatMap(({ pieces }) =>
    pieces.map(({ order_line_id, quantity }) => ({ id: order_line_id, count: quantity })),
  )
}

const ONE_AT_A_TIME =
  "There is a return for this order already. You can ask for another one when it is finished."
/** Why nothing of this order can come back now, or null */
function refusal({ status, window, open, lines }: ReturnableOrder): string | null {
  if (open) return ONE_AT_A_TIME
  if (!window || !MOVES[status].includes("return_requested")) {
    return status === "closed" ? TOO_LATE : "This order can be returned after it was delivered."
  }
  if (!window.can_return && !window.can_report) return TOO_LATE
  return lines.some(({ left }) => left > 0)
    ? null
    : "Every piece of this order has come back already."
}

export type Wish = {
  pieces: {
    order_line_id: string
    quantity: number
    reason: ReturnReason
    outcome: Outcome
    /** Another piece or size. Without it: the same piece again */
    exchange_variant_id?: string | undefined
  }[]
  files: string[]
  note?: string | null | undefined
}

const wrong = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
const refuse = (type: string, message: string) => new Refusal(409, { type, message })

type NewPiece = Omit<Wish["pieces"][number], "quantity"> & {
  at_fault: boolean
  value_paise: Paise
}

/** Null for an unknown order. `customerId`: the login, needed for store credit and exchanges, because both live in an account. */
export async function askForReturn(
  container: MedusaContainer,
  orderId: string,
  wish: Wish,
  { customerId, now = new Date() }: { customerId: string | null; now?: Date },
): Promise<string | "login_needed" | null> {
  const sql = sqlFrom(container)
  const seen = await returnableOrder(sql, orderId, now)
  if (!seen) return null
  const no = refusal(seen)
  if (no) throw refuse("not_possible", no)
  const settings = await readSetting(sql, "returns")
  const pieces = await priced(sql, seen, wish)
  const fee = pickupFee(pieces, settings)
  const asCredit = pieces.filter(({ outcome }) => outcome !== "refund")
  if (asCredit.length > 0 && !customerId) return "login_needed"
  const credit = asCredit.reduce((sum, { value_paise }) => sum + value_paise, 0)
  if (fee >= credit && fee > 0) {
    throw refuse(
      "not_worth_it",
      `The pickup costs ${formatINR(fee)}, and that is all you would get back for this return.`,
    )
  }
  const files = await lookAtFiles(container, wish.files, { orderId, purpose: "return", by: null })
  const at_fault = pieces.some((piece) => piece.at_fault)
  if (at_fault && files.length === 0) {
    throw refuse("proof_needed", "Please add photos or a video that show what is damaged or wrong.")
  }
  await checkReplacements(sql, seen, pieces)

  const id = letterId("ret")
  await inTransaction(container, async (tx) => {
    // Waits for the row of the order. Of two taps at the same moment only the first one moves it
    const isFirst = await OrderOpsService.transition(tx, orderId, "return_requested", {
      actor: { type: "customer", id: customerId },
      reason: "Return requested",
    })
    if (!isFirst) throw refuse("not_possible", ONE_AT_A_TIME)
    if (countAll(await paidBackOtherwise(tx, orderId)) !== seen.paidBack) {
      throw refuse("busy", "This order was being changed at this moment. Please try again.")
    }
    await tx(
      `insert into return_request (id, order_id, number, at_fault, fee_paise, credit_customer_id, note)
       values (?, ?, (select count(*) + 1 from return_request where order_id = ?), ?, ?, ?, ?)`,
      [
        id,
        orderId,
        orderId,
        at_fault,
        fee,
        asCredit.length > 0 ? customerId : null,
        wish.note || null,
      ],
    )
    for (const piece of pieces) {
      await tx(
        `insert into return_piece (id, return_id, order_id, order_line_id, reason, at_fault, outcome, exchange_variant_id, value_paise)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          letterId("rpiece"),
          id,
          orderId,
          piece.order_line_id,
          piece.reason,
          piece.at_fault,
          piece.outcome,
          piece.exchange_variant_id ?? null,
          piece.value_paise,
        ],
      )
    }
    if (files.length > 0) await keepFiles(tx, files, id)
  })
  await announceRequest(container, id)
  return id
}

/** One entry for each single piece, with the reason as it counts today and with its worth */
async function priced(sql: Sql, order: ReturnableOrder, { pieces }: Wish): Promise<NewPiece[]> {
  const before = await piecesBack(sql, order.orderId)
  const taken = new Map<string, number>()
  return pieces.flatMap(({ quantity, ...piece }) => {
    const known = order.lines.find(({ line }) => line.order_line_id === piece.order_line_id)
    if (!known) throw wrong("A piece isn't in this order.")
    const already = taken.get(piece.order_line_id) ?? 0
    if (already + quantity > known.left) {
      throw refuse(
        "too_many",
        `Only ${known.left} of ${known.line.title} can still be returned from this order.`,
      )
    }
    const rule = ruleFor(known, piece.reason, order.window as Window)
    if (rule.problem !== null) throw refuse("not_possible", rule.problem)
    if (!rule.outcomes.includes(piece.outcome)) {
      throw refuse(
        "not_possible",
        "The money can only go back for pieces that were damaged or wrong, and reported in time. Please choose an exchange or store credit.",
      )
    }
    if (piece.outcome !== "exchange" && piece.exchange_variant_id) {
      throw wrong("Another piece can only be chosen for an exchange.")
    }
    const same = !piece.exchange_variant_id || piece.exchange_variant_id === known.line.variant_id
    if (piece.outcome === "exchange" && same && !rule.at_fault) {
      throw wrong("Please choose the piece or size that you want instead.")
    }
    return Array.from({ length: quantity }, () => {
      const sofar = [...taken].map(([order_line_id, count]) => ({ order_line_id, quantity: count }))
      const one = [{ order_line_id: piece.order_line_id, quantity: 1 }]
      const value_paise = valueOfPieces(
        order.snapshot,
        one,
        [...before, ...sofar].filter(({ quantity: some }) => some > 0),
      )
      taken.set(piece.order_line_id, (taken.get(piece.order_line_id) ?? 0) + 1)
      const { exchange_variant_id, ...rest } = piece
      return {
        ...rest,
        exchange_variant_id: same ? undefined : exchange_variant_id,
        at_fault: rule.at_fault,
        value_paise,
      }
    })
  })
}

/** Can the pieces that they want instead be had? Better to hear it now than after the parcel was sent. */
async function checkReplacements(
  sql: Sql,
  order: ReturnableOrder,
  pieces: readonly Pick<NewPiece, "outcome" | "exchange_variant_id" | "order_line_id">[],
): Promise<void> {
  const short = await shortReplacements(sql, order.snapshot, pieces)
  if (short.length > 0) {
    throw refuse(
      "sold_out",
      "The piece you want instead is sold out. Please choose another one, or store credit.",
    )
  }
}

/** Which of the wanted replacements can't be sold now */
export async function shortReplacements(
  sql: Sql,
  snapshot: Snapshot,
  pieces: readonly {
    outcome: Outcome
    exchange_variant_id?: string | null | undefined
    order_line_id: string
  }[],
): Promise<string[]> {
  const wanted = new Map<string, number>()
  for (const piece of pieces.filter(({ outcome }) => outcome === "exchange")) {
    const variant = replacementOf(snapshot, piece)
    wanted.set(variant, (wanted.get(variant) ?? 0) + 1)
  }
  if (wanted.size === 0) return []
  const channels = snapshot.sales_channel_id ? [snapshot.sales_channel_id] : []
  const found = await findPieces(sql, channels, wanted)
  return [...wanted.keys()].filter((id) => {
    const piece = found.get(id)
    return !piece || !(piece.ready || piece.made_to_order)
  })
}

export const replacementOf = (
  snapshot: Snapshot,
  {
    exchange_variant_id,
    order_line_id,
  }: { exchange_variant_id?: string | null | undefined; order_line_id: string },
): string =>
  exchange_variant_id ??
  snapshot.lines.find((line) => line.order_line_id === order_line_id)?.variant_id ??
  ""

async function announceRequest(container: MedusaContainer, id: string): Promise<void> {
  const sql = sqlFrom(container)
  const [row] = await sql<{ order_id: string; number: number }>(
    "select order_id, number from return_request where id = ?",
    [id],
  )
  const contact = row && (await contactOfOrder(sql, row.order_id))
  if (!row || !contact) return
  const request = returnNumber(contact.number, row.number)
  await tellCustomer(container, contact, {
    event: "return.requested",
    template: "return_requested",
    params: { name: callName(contact.name), request, number: contact.number },
    key: `return-requested:${id}`,
    orderId: row.order_id,
  })
  await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
    severity: "info",
    key: `return:asked:${id}`,
    title: `Return ${request} waits for your answer`,
    details: "Please look at the photos and approve or refuse it within 24 hours.",
  })
}

type ReturnRow = {
  id: string
  number: number
  status: string
  fee_paise: Paise
  refuse_reason: string | null
  created_at: Date
  sent_back_at: Date | null
  cart_id: string | null
  exchange_status: string | null
  expires_at: Date | null
  new_number: number | null
}
/** For the customer: what can come back, why something can't, and the returns so far. Null for an unknown order */
export async function returnsOf(sql: Sql, orderId: string, now = new Date()) {
  const order = await returnableOrder(sql, orderId, now)
  if (!order) return null
  const [settings, [named], rows, pieces] = await Promise.all([
    readSetting(sql, "returns"),
    sql<{ display_id: number }>(`select display_id from "order" where id = ?`, [orderId]),
    sql<ReturnRow>(
      `select r.id, r.number, r.status, r.fee_paise, r.refuse_reason, r.created_at, r.sent_back_at, x.cart_id, x.status as exchange_status,
         x.expires_at, o.display_id as new_number
       from return_request r left join lateral (
         select e.cart_id, e.status, e.expires_at, e.order_id from return_exchange e where e.return_id = r.id
           and exists (select 1 from return_piece p where p.return_id = e.return_id and p.round = e.round and p.outcome = 'exchange')
         order by e.status = 'open' desc, e.round desc limit 1) x on true left join "order" o on o.id = x.order_id
       where r.order_id = ? order by r.number desc`,
      [orderId],
    ),
    sql<{
      return_id: string
      order_line_id: string
      reason: ReturnReason
      outcome: Outcome
      value_paise: Paise
      result: string | null
    }>(
      "select return_id, order_line_id, reason, outcome, value_paise, result from return_piece where order_id = ? order by created_at, id",
      [orderId],
    ),
  ])
  const problem = refusal(order)
  const { window } = order
  return {
    can_return: problem === null,
    problem,
    until: window?.until ?? null,
    damage_until: window?.damage_until ?? null,
    pickup_fee_paise: settings.reverse_pickup_fee_paise,
    pieces: problem
      ? []
      : order.lines.map(({ line, left, ...facts }) => ({
          order_line_id: line.order_line_id,
          title: line.title,
          variant_title: line.details.variant_title,
          thumbnail: line.details.thumbnail,
          quantity: left,
          reasons:
            left === 0
              ? []
              : RETURN_REASONS.map((reason) => {
                  const { at_fault, outcomes, problem } = ruleFor(facts, reason, window as Window)
                  return { reason, outcomes, problem, needs_proof: at_fault, free_pickup: at_fault }
                }),
        })),
    returns: await Promise.all(
      rows.map(async ({ cart_id, exchange_status, expires_at, new_number, ...row }) => ({
        ...row,
        number: returnNumber(named?.display_id ?? 0, row.number),
        pieces: pieces
          .filter(({ return_id }) => return_id === row.id)
          .map(({ return_id: _, ...piece }) => piece),
        files: (await filesOf(sql, { returnId: row.id })).filter(
          ({ purpose }) => purpose !== "packing",
        ),
        exchange: exchange_status && {
          status: exchange_status,
          order_number: new_number === null ? null : orderNumber(new_number),
          /** To pay the difference: the checkout opens with this cart */
          cart_id: exchange_status === "open" ? cart_id : null,
          until: exchange_status === "open" ? expires_at : null,
        },
      })),
    ),
  }
}
