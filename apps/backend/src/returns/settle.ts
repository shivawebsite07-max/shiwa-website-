/**
 * What the customer gets for pieces that have passed the check (Task 7.4; RX-03, RX-05; PRD §11; ADR 0037): money back, store credit, or a
 * replacement that is paid with store credit. Done right after the check, and looked at again every minute until everything has arrived.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import type { Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { SYSTEM, type OrderStatus } from "../orders/moves"
import { OrderOpsService } from "../orders/order-ops"
import { chargesOf, isWholeOrder, valueOfPieces, type Piece } from "../refunds/amount"
import {
  addOrderRefund,
  approveRefund,
  askForApproval,
  piecesBack,
  type RefundRow,
} from "../refunds/requests"
import type { RefundStatus } from "../refunds/rules"
import { piecesOf, refuseStep, returnById, type Return, type ReturnedPiece } from "./decide"
import { exchangeOf, openExchange, workOnExchange } from "./exchange"
import { shortReplacements } from "./request"
import type { Outcome } from "./rules"

const snapshotOf = async (sql: Sql, orderId: string): Promise<Snapshot> => {
  const [order] = await sql<{ snapshot: Snapshot }>(
    "select a.snapshot from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?",
    [orderId],
  )
  if (!order) throw new Error(`Order ${orderId} has no snapshot`)
  return order.snapshot
}

const grouped = (pieces: readonly { order_line_id: string }[]): Piece[] => {
  const counts = new Map<string, number>()
  for (const { order_line_id: id } of pieces) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts].map(([order_line_id, quantity]) => ({ order_line_id, quantity }))
}

/** The key names the return: the database looks there whether a piece has passed */
const keyOf = ({ id, round }: Pick<Return, "id" | "round">, part: "money" | "credit") =>
  `return-${id}-${round}-${part}`

type Asked = { id: string; key: string; status: RefundStatus; part_of: string | null }
const askedFor = (sql: Sql, { id, round }: Pick<Return, "id" | "round">): Promise<Asked[]> =>
  sql<Asked>(
    "select id, key, status, part_of from refund_request where key like 'return-' || ? || '-' || ? || '-%' order by key",
    [id, String(round)],
  )

export type Shares = { money: Paise; credit: Paise; exchange: Paise }
/**
 * How much is money, how much is store credit, and which part of that credit pays the replacement. Delivery, gift wrap and COD fee go back too when
 * the whole order was damaged or wrong and nothing is replaced. The pickup fee is taken off the store credit first.
 */
export function shareReturn(
  snapshot: Snapshot,
  pieces: readonly Pick<ReturnedPiece, "order_line_id" | "outcome" | "at_fault">[],
  { before, feePaise }: { before: readonly Piece[]; feePaise: Paise },
): Shares {
  const of = (...outcomes: Outcome[]) =>
    grouped(pieces.filter(({ outcome }) => outcomes.includes(outcome)))
  const refund = of("refund")
  const credit = of("store_credit")
  const exchange = of("exchange")
  const worth = (list: Piece[], ...earlier: Piece[][]) =>
    list.length > 0 ? valueOfPieces(snapshot, list, [...before, ...earlier.flat()]) : 0
  const whole =
    exchange.length === 0 &&
    pieces.every(({ at_fault }) => at_fault) &&
    isWholeOrder(snapshot, grouped(pieces))
  const extra = whole ? chargesOf(snapshot) : 0
  const money = worth(refund) + (refund.length > 0 ? extra : 0)
  const kept = worth(credit, refund) + (refund.length === 0 && credit.length > 0 ? extra : 0)
  const swapped = worth(exchange, refund, credit)
  const feeOnKept = Math.min(feePaise, kept)
  const forExchange = Math.max(0, swapped - (feePaise - feeOnKept))
  return { money, credit: kept - feeOnKept + forExchange, exchange: forExchange }
}

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

/** Does the next step, and can be called any number of times. */
export async function settleReturn(container: MedusaContainer, id: string): Promise<void> {
  await container.resolve(Modules.LOCKING).execute(`return:${id}`, () => settle(container, id), {
    timeout: 5,
  })
}

async function settle(container: MedusaContainer, id: string): Promise<void> {
  const sql = sqlFrom(container)
  const found = await returnById(sql, id)
  if (found?.status !== "checked") return
  const pieces = (await piecesOf(sql, id)).filter(({ result }) => result === "passed")
  if ((await askedFor(sql, found)).length === 0) {
    if (!(await ask(container, found, pieces))) return
  }
  const asked = await askedFor(sql, found)
  if (asked.some(({ status }) => status === "rejected")) {
    await stuck(container, found, "refund_refused")
    return
  }
  const exchange = await exchangeOf(sql, found)
  const credited = asked.filter(({ key }) => key.startsWith(keyOf(found, "credit")))
  if (exchange?.status === "open" && credited.every(({ status }) => status === "completed")) {
    await workOnExchange(container, found, exchange, pieces)
  }
  await finish(container, id)
}

/** Asks for the money. False: something must be decided first */
async function ask(
  container: MedusaContainer,
  found: Return,
  pieces: readonly ReturnedPiece[],
): Promise<boolean> {
  const sql = sqlFrom(container)
  const { id, orderId } = found
  const snapshot = await snapshotOf(sql, orderId)
  // Before the value of the piece becomes credit: a damaged piece that can't be replaced may still be paid back in money
  if ((await shortReplacements(sql, snapshot, pieces)).length > 0) {
    await stuck(container, found, "sold_out")
    return false
  }
  let rows: RefundRow[]
  try {
    rows = await inTransaction(container, async (tx) => {
      await tx("select 1 from order_ops where order_id = ? for update", [orderId])
      const now = await returnById(tx, id, { lock: true })
      if (now?.status !== "checked" || now.round !== found.round) return []
      const before = await piecesBack(tx, orderId, "")
      const shares = shareReturn(snapshot, pieces, { before, feePaise: found.feePaise })
      const made: RefundRow[] = []
      for (const part of ["money", "credit"] as const) {
        const amountPaise = shares[part]
        if (amountPaise === 0) continue
        const mine = pieces.filter(({ outcome }) => (outcome === "refund") === (part === "money"))
        const { row } = await addOrderRefund(tx, {
          key: keyOf(found, part),
          type: "return_qc_passed",
          reason: "returned",
          orderId,
          amountPaise,
          computedPaise: amountPaise,
          pieces: grouped(mine),
          creditTo: part === "credit" ? found.creditCustomerId : null,
          requestedBy: found.checkedBy,
        })
        made.push(row)
      }
      if (shares.exchange > 0) await openExchange(tx, found, shares.exchange)
      await tx("update return_request set problem = null, updated_at = now() where id = ?", [id])
      return made
    })
  } catch (error) {
    // Somebody has paid these pieces back in another way since
    if (!(error instanceof MedusaError)) throw error
    loggerOf(container).warn(`Return ${id}: ${error.message}`)
    await stuck(container, found, "pieces_paid_back")
    return false
  }
  for (const row of rows) {
    // Store credit up to the limit needs one person, and that is the one who has checked the piece (PRD §11). Money always waits for a decision
    if (row.key === keyOf(found, "credit") && row.approval === "one" && found.checkedBy) {
      await approveRefund(container, row.id, { by: found.checkedBy, isOwner: false })
    } else await askForApproval(container, row)
  }
  return true
}

const STUCK = {
  sold_out:
    "The piece they want instead is sold out. Please ask the customer what they want instead, and change the return.",
  refund_refused:
    "Its refund was refused. Please decide what the customer gets instead, and change the return.",
  pieces_paid_back:
    "Money for these pieces went back before, in another way. Please look at the refunds of the order.",
}
/** The staff must decide. Told once. */
async function stuck(
  container: MedusaContainer,
  { id }: Return,
  problem: keyof typeof STUCK,
): Promise<void> {
  const [changed] = await sqlFrom(container)(
    "update return_request set problem = ?, updated_at = now() where id = ? and problem is distinct from ? returning id",
    [problem, id, problem],
  )
  if (!changed) return
  await alertOwner(loggerOf(container), {
    severity: "warning",
    key: `return:stuck:${id}`,
    title: "A return needs a decision",
    details: `Return ${id}. ${STUCK[problem]}`,
  })
}

/** Everything has arrived: the return and the order are finished. */
async function finish(container: MedusaContainer, id: string): Promise<void> {
  await inTransaction(container, async (sql) => {
    const seen = await returnById(sql, id)
    if (!seen) return
    await sql("select 1 from order_ops where order_id = ? for update", [seen.orderId])
    const found = await returnById(sql, id, { lock: true })
    if (found?.status !== "checked") return
    const asked = await askedFor(sql, found)
    const exchange = await exchangeOf(sql, found)
    if (asked.length === 0 || asked.some(({ status }) => status !== "completed")) return
    if (exchange?.status === "open") return
    const to: OrderStatus = asked.some(({ key }) => key.startsWith(keyOf(found, "money")))
      ? "refunded"
      : exchange?.status === "ordered"
        ? "exchanged"
        : "store_credit"
    await sql(
      "update return_request set status = 'settled', settled_at = now(), problem = null, updated_at = now() where id = ?",
      [id],
    )
    await OrderOpsService.transition(sql, found.orderId, to, {
      actor: SYSTEM,
      reason: "The return is finished",
    })
  })
}

/** Every minute. Returns how many it has looked at. */
export async function workOnReturns(
  container: MedusaContainer,
  { stopAt = Date.now() + 20_000 } = {},
): Promise<number> {
  const due = await sqlFrom(container)<{ id: string }>(
    // Those where the staff must decide first wait for that
    `select r.id from return_request r where r.status = 'checked' and r.problem is null order by r.updated_at limit 100`,
  )
  let count = 0
  for (const { id } of due) {
    if (Date.now() > stopAt) break
    try {
      await settleReturn(container, id)
      count += 1
    } catch (error) {
      loggerOf(container).error(`Return ${id} could not go on: ${errorNote(error)}`)
    }
    // So that all of them get their turn
    await sqlFrom(container)(
      "update return_request set updated_at = now() where id = ? and status = 'checked'",
      [id],
    )
  }
  return count
}

export type NewOutcome = {
  pieces: { id: string; outcome: Outcome; exchange_variant_id?: string | undefined }[]
}
/**
 * The customer gets something else than they asked for: the replacement is sold out, or the refund was refused. Only while nothing was given yet.
 * Null for an unknown return.
 */
export async function changeOutcome(
  container: MedusaContainer,
  id: string,
  { pieces: wanted }: NewOutcome,
): Promise<true | null> {
  const sql = sqlFrom(container)
  const seen = await returnById(sql, id)
  if (!seen) return null
  const snapshot = await snapshotOf(sql, seen.orderId)
  await inTransaction(container, async (tx) => {
    await tx("select 1 from order_ops where order_id = ? for update", [seen.orderId])
    const found = (await returnById(tx, id, { lock: true })) as Return
    if (found.status !== "checked") throw refuseStep(`This return is ${found.status}.`)
    if ((await askedFor(tx, found)).some(({ status }) => status !== "rejected")) {
      throw refuseStep("Money or credit for this return was asked for already.")
    }
    const pieces = (await piecesOf(tx, id)).filter(({ result }) => result === "passed")
    for (const wish of wanted) {
      const piece = pieces.find((one) => one.id === wish.id)
      if (!piece) throw refuseStep("This piece isn't in the return, or it didn't pass the check.")
      if (wish.outcome === "refund" && !piece.at_fault) {
        throw refuseStep("The money can only go back for pieces that were damaged or wrong.")
      }
      if (wish.outcome !== "refund" && !found.creditCustomerId) {
        throw refuseStep(
          "This customer has no account, so there is no store credit and no exchange. Please choose the refund.",
        )
      }
      const other = wish.outcome === "exchange" ? wish.exchange_variant_id : undefined
      if (wish.outcome === "exchange" && !other && !piece.at_fault) {
        throw refuseStep("Please choose the piece they want instead.")
      }
      const line = snapshot.lines.find((one) => one.order_line_id === piece.order_line_id)
      await tx(
        "update return_piece set outcome = ?, exchange_variant_id = ?, updated_at = now() where id = ?",
        [wish.outcome, other && other !== line?.variant_id ? other : null, piece.id],
      )
    }
    await tx(
      "update return_exchange set status = 'ended', updated_at = now() where return_id = ? and status = 'open'",
      [id],
    )
    await tx(
      "update return_request set round = round + 1, problem = null, updated_at = now() where id = ?",
      [id],
    )
  })
  await settleReturn(container, id)
  return true
}
