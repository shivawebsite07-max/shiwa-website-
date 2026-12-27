/**
 * The one way to change the status of an order (Task 6.5; rule 6, PRD §10; ADR 0024, section 5; ADR 0028). `moves.ts` says what is allowed;
 * the database checks it again and writes the history. Every function takes the caller's `sql`, so a status changes together with what
 * caused it, or not at all.
 */
import { LedgerService } from "../ledger/service"
import type { Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import type { PayBy } from "../checkout/before-payment"
import { recordRefusal } from "../checkout/signals"
import { MOVES, type Actor, type OrderStatus } from "./moves"

export type OrderOps = {
  orderId: string
  cartId: string
  holdId: string | null
  attemptId: string | null
  method: PayBy
  status: OrderStatus
  heldFrom: OrderStatus | null
  /** Why somebody must look at this order before it is packed (AD-17) */
  reviewReasons: string[]
  reviewClearedAt: Date | null
  placedAt: Date | null
  createdAt: Date
}
const COLUMNS = `order_id as "orderId", cart_id as "cartId", hold_id as "holdId", attempt_id as "attemptId", payment_method as method, status,
  held_from as "heldFrom", review_reasons as "reviewReasons", review_cleared_at as "reviewClearedAt", placed_at as "placedAt",
  created_at as "createdAt"`

/** This move isn't in the list, or the order was changed by somebody else in the meantime. Nothing was changed. */
export class MoveRefused extends Error {
  override name = "MoveRefused"
  constructor(
    readonly from: OrderStatus | null,
    readonly to: OrderStatus,
  ) {
    super(from ? `An order can't go from ${from} to ${to}` : "Order was not found")
  }
}

/** Nothing leaves the shop before every piece has its tag number and weight written down (AD-19). `packOrder()` does both. */
export class NotRecorded extends MoveRefused {
  constructor(from: OrderStatus) {
    super(from, "packed")
    this.message = "Please enter the tag numbers, weights and photos first (packing record)"
  }
}

export async function orderOpsOf(sql: Sql, orderId: string): Promise<OrderOps | undefined> {
  const [row] = await sql<OrderOps>(`select ${COLUMNS} from order_ops where order_id = ?`, [
    orderId,
  ])
  return row
}

/** Notes the order that a payment is started for, or that it is now paid for in another way. */
export async function noteOrderToPay(
  sql: Sql,
  order: { orderId: string; cartId: string; holdId: string; attemptId: string; method: PayBy },
): Promise<void> {
  await sql(
    `insert into order_ops (id, order_id, cart_id, hold_id, attempt_id, payment_method, status, review_reasons, actor_type)
     values (?, ?, ?, ?, ?, ?, 'pending_payment', '[]', 'customer')
     on conflict (order_id) do update set attempt_id = excluded.attempt_id, payment_method = excluded.payment_method, updated_at = now()
       where order_ops.status = 'pending_payment'
         and (order_ops.attempt_id, order_ops.payment_method) is distinct from (excluded.attempt_id, excluded.payment_method)`,
    [letterId("ops"), order.orderId, order.cartId, order.holdId, order.attemptId, order.method],
  )
}

export type Change = {
  actor: Actor
  /** Shown to staff. Never a name, phone number or address */
  reason?: string | null
  /** With "on_hold": what must be looked at (added to what is there already) */
  review?: readonly string[]
}

export const OrderOpsService = {
  /**
   * Moves an order to another status and notes who did it and why. Throws `MoveRefused` when it isn't allowed. An order that is there
   * already stays as it is, without a second line in the history, so a repeated message does no harm. Returns whether it moved.
   */
  async transition(
    sql: Sql,
    orderId: string,
    to: OrderStatus,
    { actor, reason = null, review = [] }: Change,
  ): Promise<boolean> {
    const [now] = await sql<Pick<OrderOps, "status" | "heldFrom" | "reviewReasons" | "method">>(
      `select status, held_from as "heldFrom", review_reasons as "reviewReasons", payment_method as method from order_ops where order_id = ? for update`,
      [orderId],
    )
    if (!now) throw new MoveRefused(null, to)
    if (now.status === to) return false
    if (!canMove(now, to)) throw new MoveRefused(now.status, to)
    if (to === "packed" && !(await packingComplete(sql, orderId))) throw new NotRecorded(now.status)
    const reasons = [...new Set([...now.reviewReasons, ...review])]
    await sql(
      `update order_ops set status = ?, held_from = ?, review_reasons = ?, actor_type = ?, actor_id = ?, reason = ?, updated_at = now()
       where order_id = ?`,
      [
        to,
        to === "on_hold" ? now.status : null,
        JSON.stringify(reasons),
        actor.type,
        actor.id ?? null,
        reason,
        orderId,
      ],
    )
    // Refused at the door (Flow C): after some of these there is no more cash on delivery for this customer (CO-07)
    if (to === "rto" && now.method === "cod") await recordRefusal(sql, orderId)
    if (to === "delivered" && now.method === "cod") await noteCash(sql, orderId)
    return true
  },

  /**
   * The owner has looked at the order (AD-17): it may be packed, and goes back to where it was. An order that isn't on hold yet, such as a
   * cash order that the customer hasn't confirmed, is only cleared.
   */
  async release(sql: Sql, orderId: string, by: string, reason: string | null): Promise<void> {
    const [row] = await sql<{ heldFrom: OrderStatus | null }>(
      `update order_ops set review_cleared_at = coalesce(review_cleared_at, now()), review_cleared_by = coalesce(review_cleared_by, ?),
         updated_at = now() where order_id = ? returning held_from as "heldFrom"`,
      [by, orderId],
    )
    if (!row) throw new MoveRefused(null, "on_hold")
    if (!row.heldFrom) return
    const actor = { type: "user", id: by } as const
    await OrderOpsService.transition(sql, orderId, row.heldFrom, { actor, reason })
  },
}

/** Has every piece of the order its line in the packing record? */
async function packingComplete(sql: Sql, orderId: string): Promise<boolean> {
  const [row] = await sql<{ complete: boolean }>(
    `select p.pieces = coalesce((select sum((l->>'quantity')::int) from checkout_attempt a, jsonb_array_elements(a.snapshot->'lines') l
       where a.id = s.attempt_id), p.pieces) as complete
     from order_ops s join packing_record p on p.order_id = s.order_id where s.order_id = ?`,
    [orderId],
  )
  return row?.complete === true
}

/** The courier has collected the money for us (PRD §11). Written in the same step as the status. */
async function noteCash(sql: Sql, orderId: string): Promise<void> {
  // Without the part that store credit has paid
  const [order] = await sql<{ paise: Paise }>(
    `select a.amount_paise::float8 as paise from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.order_id = ?`,
    [orderId],
  )
  if (!order) throw new Error(`Cash order ${orderId} has no amount`)
  await LedgerService.cashCollected(sql, {
    orderId,
    amountPaise: order.paise,
    occurredAt: new Date(),
  })
}

/** Whether the order may take this step now. An order on hold only goes back to where it was, or is cancelled. */
export const canMove = (
  { status, heldFrom }: Pick<OrderOps, "status" | "heldFrom">,
  to: OrderStatus,
): boolean =>
  MOVES[status].includes(to) && (status !== "on_hold" || to === "cancelled" || to === heldFrom)

export type HistoryLine = {
  from_status: OrderStatus | null
  to_status: OrderStatus
  actor_type: string
  actor_id: string | null
  reason: string | null
  created_at: Date
}
export const historyOf = (sql: Sql, orderId: string): Promise<HistoryLine[]> =>
  sql<HistoryLine>(
    `select from_status, to_status, actor_type, actor_id, reason, created_at from order_ops_history
     where order_id = ? order by created_at, id`,
    [orderId],
  )
