/**
 * What the customer gets for pieces that have passed the check (Task 7.4; RX-03, RX-05; PRD §11; ADR 0037): money back, store credit, or a
 * replacement that is paid with store credit. Done right after the check, and looked at again every minute until everything has arrived.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { isOrderDisputed } from "../disputes/disputes"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { formatINR, shareOut, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { SYSTEM, type OrderStatus } from "../orders/moves"
import { OrderOpsService } from "../orders/order-ops"
import { chargesOf, isWholeOrder, valueOfPieces, type Piece } from "../refunds/amount"
import {
  addOrderRefund,
  approveRefund,
  askForApproval,
  hasUndecided,
  leftOfOrder,
  piecesBack,
  type RefundRow,
} from "../refunds/requests"
import type { Approval, RefundStatus } from "../refunds/rules"
import {
  piecesOf,
  refuseStep,
  returnById,
  tellResult,
  type Return,
  type ReturnedPiece,
} from "./decide"
import { exchangesOf, openExchange, workOnExchange } from "./exchange"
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

type Part = "money" | "credit"
/** Each part of a return is asked for and decided by itself */
const partOf = ({ outcome }: Pick<ReturnedPiece, "outcome">): Part =>
  outcome === "refund" ? "money" : "credit"

/** The key names the return: the database looks there whether a piece has passed */
const keysOf = (id: string) => `return-${id}-`
const keyOf = ({ id, round }: Pick<Return, "id" | "round">, part: Part) =>
  `${keysOf(id)}${round}-${part}`

type Asked = {
  id: string
  round: number
  part: Part
  status: RefundStatus
  /** The second half of a part, for an order that was paid in two ways */
  part_of: string | null
  approval: Approval
  amount_paise: Paise
}
/** Everything that was asked for in all rounds */
const askedFor = (sql: Sql, id: string): Promise<Asked[]> =>
  sql<Asked>(
    `select id, split_part(key, '-', 3)::int as round, split_part(key, '-', 4) as part, status, part_of, approval, amount_paise::float8 as amount_paise
     from refund_request where starts_with(key, ?) order by key`,
    [keysOf(id)],
  )
const isRefused = (
  piece: Pick<ReturnedPiece, "round" | "outcome">,
  asked: readonly Pick<Asked, "round" | "part" | "status">[],
): boolean =>
  asked.some(
    ({ round, part, status }) =>
      status === "rejected" && round === piece.round && part === partOf(piece),
  )

export type Shares = { money: Paise; credit: Paise; exchange: Paise }
const sum = (amounts: readonly Paise[]): Paise => amounts.reduce((a, b) => a + b, 0)
/** What the customer still gets for a piece */
const worthOf = ({ value_paise, paid_paise }: Pick<ReturnedPiece, "value_paise" | "paid_paise">) =>
  value_paise - paid_paise

/**
 * Delivery, gift wrap and COD fee go back too when the whole order was damaged or wrong and nothing is replaced. `pieces`: all of the return, in every
 * round. What an earlier round has given of it is taken off.
 */
export function chargesDue(
  snapshot: Snapshot,
  pieces: readonly Pick<
    ReturnedPiece,
    "order_line_id" | "outcome" | "at_fault" | "value_paise" | "paid_paise" | "round"
  >[],
  asked: readonly Pick<Asked, "round" | "part" | "status" | "amount_paise">[] = [],
): Paise {
  const isAll =
    pieces.every(({ at_fault, outcome }) => at_fault && outcome !== "exchange") &&
    isWholeOrder(snapshot, grouped(pieces))
  if (!isAll) return 0
  const given = sum(
    asked.flatMap(({ status, amount_paise }) => (status === "rejected" ? [] : [amount_paise])),
  )
  const rounds = new Set(asked.map(({ round }) => round))
  const forPieces = sum(
    pieces.map((piece) =>
      rounds.has(piece.round) && !isRefused(piece, asked) ? piece.value_paise : piece.paid_paise,
    ),
  )
  return Math.max(0, chargesOf(snapshot) - Math.max(0, given - forPieces))
}

/**
 * How much is money, how much is store credit, and which part of that credit pays the replacement. Every piece brings what the customer was told when
 * they asked for the return, to the paisa. Did a part of the order's money go back before (goodwill), then all of them share what is left. The
 * pickup fee is taken off the store credit first.
 */
export function shareReturn(
  pieces: readonly Pick<ReturnedPiece, "outcome" | "value_paise" | "paid_paise">[],
  {
    feePaise,
    chargesPaise,
    leftPaise,
  }: { feePaise: Paise; /** `chargesDue()` */ chargesPaise: Paise; leftPaise: Paise },
): Shares {
  const full = [...pieces.map(worthOf), chargesPaise]
  const values = sum(full) > leftPaise ? shareOut(leftPaise, full) : full
  const charges = values[pieces.length] ?? 0
  const worth = (wanted: Outcome) =>
    sum(pieces.map(({ outcome }, at) => (outcome === wanted ? (values[at] ?? 0) : 0)))
  const hasRefund = pieces.some(({ outcome }) => outcome === "refund")
  const money = worth("refund") + (hasRefund ? charges : 0)
  const kept = worth("store_credit") + (hasRefund ? 0 : charges)
  const swapped = worth("exchange")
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
  const pieces = await passedPieces(sql, id)
  if (!(await askedFor(sql, id)).some(({ round }) => round === found.round)) {
    await ask(container, found, pieces)
  }
  await approveCredit(container, found, await askedFor(sql, id))
  const asked = await askedFor(sql, id)
  // The other part goes on: a replacement doesn't wait for a decision about money
  if (pieces.some((piece) => isRefused(piece, asked))) {
    await stuck(container, found, "refund_refused")
  }
  for (const exchange of await exchangesOf(sql, id)) {
    const credited = asked.filter(
      ({ round, part }) => round === exchange.round && part === "credit",
    )
    if (exchange.status !== "open" || credited.some(({ status }) => status !== "completed")) {
      continue
    }
    const swapped = pieces.filter(({ round }) => round === exchange.round)
    await workOnExchange(container, found, exchange, swapped)
  }
  await finish(container, id)
}

const passedPieces = async (sql: Sql, id: string): Promise<ReturnedPiece[]> =>
  (await piecesOf(sql, id)).filter(({ result }) => result === "passed")

/**
 * Store credit up to the limit needs one person, and that is the one who has checked the piece (PRD §11). Money always waits for a decision. Looked at
 * every time, so it also happens when the server stopped right after the check.
 */
async function approveCredit(
  container: MedusaContainer,
  found: Return,
  asked: readonly Asked[],
): Promise<void> {
  if (!found.checkedBy) return
  for (const { id, part, part_of, status, approval } of asked) {
    if (part !== "credit" || part_of || status !== "requested" || approval !== "one") continue
    try {
      await approveRefund(container, id, { by: found.checkedBy, isOwner: false })
    } catch (error) {
      if (!(error instanceof MedusaError)) throw error
      // Others were asked for since, so a second person must agree. It is in the owner's daily list
      loggerOf(container).warn(`Return ${found.id}: ${error.message}`)
    }
  }
}

/** Asks for what the pieces of this round bring. Does nothing when that isn't possible yet. */
async function ask(
  container: MedusaContainer,
  found: Return,
  pieces: readonly ReturnedPiece[],
): Promise<void> {
  const sql = sqlFrom(container)
  const { id, orderId } = found
  const snapshot = await snapshotOf(sql, orderId)
  const mine = pieces.filter(({ round }) => round === found.round)
  // Before the value of the piece becomes credit: a damaged piece that can't be replaced may still be paid back in money
  if ((await shortReplacements(sql, snapshot, mine)).length > 0) {
    await stuck(container, found, "sold_out")
    return
  }
  let rows: RefundRow[] | Nothing
  try {
    rows = await inTransaction(container, async (tx) => {
      await tx("select 1 from order_ops where order_id = ? for update", [orderId])
      const now = await returnById(tx, id, { lock: true })
      const asked = await askedFor(tx, id)
      const isDone = asked.some(({ round }) => round === found.round)
      if (now?.status !== "checked" || now.round !== found.round || isDone) return []
      // Throws when somebody has paid for these pieces already
      valueOfPieces(snapshot, grouped(pieces), await piecesBack(tx, orderId, keysOf(id)))
      const leftPaise = await leftOfOrder(tx, orderId)
      const chargesPaise = chargesDue(snapshot, pieces, asked)
      const isLess = sum(mine.map(worthOf)) + chargesPaise > leftPaise
      // The bank or a person may still decide that there is more for the customer. The owner has both in the daily list
      const waits =
        (await isOrderDisputed(tx, orderId)) || (await hasUndecided(tx, orderId, keysOf(id)))
      if (isLess && waits) return []
      const shares = shareReturn(mine, { feePaise: found.feePaise, chargesPaise, leftPaise })
      if (shares.money + shares.credit === 0) return { leftPaise }
      const made: RefundRow[] = []
      for (const part of ["money", "credit"] as const) {
        const amountPaise = shares[part]
        if (amountPaise === 0) continue
        const { row } = await addOrderRefund(tx, {
          key: keyOf(found, part),
          type: "return_qc_passed",
          reason: "returned",
          orderId,
          amountPaise,
          computedPaise: amountPaise,
          // Those that were paid in part are named in the request of that part
          pieces: grouped(mine.filter((one) => partOf(one) === part && one.paid_paise === 0)),
          note: isLess
            ? `Only ${formatINR(leftPaise)} of this order was left: the rest had gone back before`
            : null,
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
    return
  }
  if ("leftPaise" in rows) {
    await endWithNothing(container, found, mine, rows)
    return
  }
  for (const row of rows) {
    // The credit that one person may approve was approved by the one who has checked the piece
    if (row.key !== keyOf(found, "credit") || row.approval !== "one") {
      await askForApproval(container, row)
    }
  }
}

type Nothing = { leftPaise: Paise }
/** The pickup costs as much as the pieces were worth, or the money of this order has gone back before. The customer hears why. */
async function endWithNothing(
  container: MedusaContainer,
  found: Return,
  mine: readonly ReturnedPiece[],
  { leftPaise }: Nothing,
): Promise<void> {
  if (!(await othersAreDone(sqlFrom(container), found.id))) return
  const worth = formatINR(sum(mine.map(worthOf)))
  // First the message, which is sent once: if we stop in between, the next minute goes on here
  await tellResult(container, found, {
    key: `return-nothing:${found.id}`,
    result: "what you sent back has passed our check",
    next:
      leftPaise === 0
        ? "the money for this order has gone back to you before, so nothing more is due"
        : `it was worth ${worth}, and the pickup costs ${formatINR(found.feePaise)}, so nothing is left to pay back`,
  })
  await inTransaction(container, async (sql) => {
    await sql("select 1 from order_ops where order_id = ? for update", [found.orderId])
    const now = await returnById(sql, found.id, { lock: true })
    if (now?.status !== "checked" || now.round !== found.round) return
    if ((await askedFor(sql, now.id)).some(({ round }) => round === now.round)) return
    if (!(await othersAreDone(sql, now.id))) return
    await end(sql, now, { reason: "The return is finished. Nothing was left to pay back" })
  })
}

/** Whatever was asked for has arrived, and nothing was refused */
async function othersAreDone(sql: Sql, id: string): Promise<boolean> {
  const asked = await askedFor(sql, id)
  return (
    !(await passedPieces(sql, id)).some((piece) => isRefused(piece, asked)) &&
    asked.every(({ status }) => ["completed", "rejected"].includes(status)) &&
    !(await exchangesOf(sql, id)).some(({ status }) => status === "open")
  )
}

async function end(
  sql: Sql,
  { id, orderId }: Return,
  { reason }: { reason: string },
): Promise<void> {
  const given = (await askedFor(sql, id)).filter(({ status }) => status === "completed")
  const isExchanged = (await exchangesOf(sql, id)).some(({ status }) => status === "ordered")
  const wantedMoney = (await passedPieces(sql, id)).every(({ outcome }) => outcome === "refund")
  const to: OrderStatus = given.some(({ part }) => part === "money")
    ? "refunded"
    : isExchanged
      ? "exchanged"
      : given.length === 0 && wantedMoney
        ? "refunded"
        : "store_credit"
  await sql(
    "update return_request set status = 'settled', settled_at = now(), problem = null, updated_at = now() where id = ?",
    [id],
  )
  await OrderOpsService.transition(sql, orderId, to, { actor: SYSTEM, reason })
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
    if (!(await askedFor(sql, id)).some(({ round }) => round === found.round)) return
    if (!(await othersAreDone(sql, id))) return
    await end(sql, found, { reason: "The return is finished" })
  })
}

/** Every minute. Returns how many it has looked at. */
export async function workOnReturns(
  container: MedusaContainer,
  { stopAt = Date.now() + 20_000 } = {},
): Promise<number> {
  const due = await sqlFrom(container)<{ id: string }>(
    // Those where the staff must decide first wait for that. Was only the money refused, the rest goes on
    `select r.id from return_request r where r.status = 'checked' and (r.problem is null or r.problem = 'refund_refused'
       or exists (select 1 from return_exchange x where x.return_id = r.id and x.status = 'open')) order by r.updated_at limit 100`,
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
 * The customer gets something else than they asked for: the replacement is sold out, or the refund was refused. What was given or is still being
 * decided stays as it is; the other pieces get a new round. Null for an unknown return.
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
    const asked = await askedFor(tx, id)
    const pieces = await passedPieces(tx, id)
    const isAsked = asked.some(({ round }) => round === found.round)
    const open = pieces.filter(
      (piece) => isRefused(piece, asked) || (!isAsked && piece.round === found.round),
    )
    if (open.length === 0) {
      throw refuseStep("Money or credit for this return was asked for already.")
    }
    const paid = paidInPart(open, asked)
    for (const wish of wanted) {
      const piece = open.find((one) => one.id === wish.id)
      if (!piece) {
        throw refuseStep(
          pieces.some((one) => one.id === wish.id)
            ? "Money or credit for this piece was asked for already."
            : "This piece isn't in the return, or it didn't pass the check.",
        )
      }
      if (wish.outcome === "refund" && !piece.at_fault) {
        throw refuseStep("The money can only go back for pieces that were damaged or wrong.")
      }
      if (wish.outcome !== "refund" && !found.creditCustomerId) {
        throw refuseStep(
          "This customer has no account, so there is no store credit and no exchange. Please choose the refund.",
        )
      }
      if (wish.outcome === "exchange" && (paid.get(piece.id) ?? 0) > 0) {
        throw refuseStep(
          "A part of the money for this piece has gone back already. Please choose the refund or store credit for the rest.",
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
    for (const piece of open) {
      await tx(
        "update return_piece set round = ?, paid_paise = ?, updated_at = now() where id = ?",
        [found.round + 1, paid.get(piece.id) ?? piece.paid_paise, piece.id],
      )
    }
    // Their credit was refused, so there is nothing to pay a replacement with
    const ended = open
      .filter((piece) => partOf(piece) === "credit")
      .map(({ round }) => String(round))
    await tx(
      "update return_exchange set status = 'ended', updated_at = now() where return_id = ? and status = 'open' and round::text = any(?)",
      [id, ended],
    )
    await tx(
      "update return_request set round = round + 1, problem = null, updated_at = now() where id = ?",
      [id],
    )
  })
  await settleReturn(container, id)
  return true
}

/**
 * An order that was paid in two ways: the store credit came back, but the bank could not take the money, and that half was given up. The next round
 * only asks for the rest. Per piece, what has gone back so far.
 */
function paidInPart(
  open: readonly ReturnedPiece[],
  asked: readonly Asked[],
): ReadonlyMap<string, Paise> {
  const paid = new Map<string, Paise>()
  for (const { round, part } of asked.filter(({ status }) => status === "rejected")) {
    const pieces = open.filter((piece) => piece.round === round && partOf(piece) === part)
    const given = asked.filter(
      (row) => row.round === round && row.part === part && row.status !== "rejected",
    )
    const worth = pieces.map(worthOf)
    const amount = Math.min(sum(given.map(({ amount_paise }) => amount_paise)), sum(worth))
    if (amount === 0) continue
    const shares = shareOut(amount, worth)
    pieces.forEach((piece, at) => paid.set(piece.id, piece.paid_paise + (shares[at] ?? 0)))
  }
  return paid
}
