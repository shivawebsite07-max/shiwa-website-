/**
 * Confirming and cancelling an order before it is packed (Task 6.8; OP-04, OP-05, PRD §10, T14, T20; ADR 0030). The customer's page, the staff,
 * the timers and, from Task 10.2, the buttons in WhatsApp all come through here.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { acceptedPayment, requestRefund } from "../checkout/gateway-payments"
import { linesOfHold } from "../checkout/holds"
import { freeLines, LockBusy, withCartLock, withStockLocks } from "../checkout/stock"
import { announceOrder, callName, contactOfOrder, refundHint, tellCustomer } from "../checkout/tell"
import { balanceOf } from "../ledger/service"
import { creditPayment, isCredit } from "../ledger/types"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import { errorNote } from "../lib/error-note"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { rejectWaiting } from "../refunds/requests"
import { SYSTEM, type Actor, type OrderStatus } from "./moves"
import { orderOpsOf, OrderOpsService, type OrderOps } from "./order-ops"

export const ORDER_CANCELLED = "order.cancelled"
export const COD_CONFIRMED = "cod.confirmed"

export type CancelCode = "by_customer" | "not_confirmed" | "by_shop"
type Cancel = {
  actor: Actor
  code: CancelCode
  note?: string | null
  /** Only while the order is still there: a timer mustn't cancel what the customer has just confirmed */
  onlyFrom?: OrderStatus
}

/**
 * The customer wants the cash order: by button, or on the phone. An order that must be looked at (AD-17) goes to "On hold" from here. Returns
 * false when it was confirmed before; throws `MoveRefused` when it is cancelled or paid online.
 */
export async function confirmCashOrder(
  container: MedusaContainer,
  orderId: string,
  { actor, reason }: { actor: Actor; reason: string },
): Promise<boolean> {
  const done = await inTransaction(container, async (sql) => {
    await sql("select id from order_ops where order_id = ? for update", [orderId])
    const order = await orderOpsOf(sql, orderId)
    if (order?.status === "on_hold" && order.heldFrom === "cod_confirmed") return false
    if (!(await OrderOpsService.transition(sql, orderId, "cod_confirmed", { actor, reason }))) {
      return false
    }
    if (order && order.reviewReasons.length > 0 && !order.reviewClearedAt) {
      await OrderOpsService.transition(sql, orderId, "on_hold", {
        actor: SYSTEM,
        reason: `To check: ${order.reviewReasons.join(", ")}`,
      })
    }
    return true
  })
  if (done) await emit(container, COD_CONFIRMED, orderId)
  return done
}

const emit = (container: MedusaContainer, name: string, id: string) =>
  container.resolve(Modules.EVENT_BUS).emit({ name, data: { id } })

/**
 * Cancels an order that isn't packed yet. Whoever paid gets everything back: the refund is asked for in the same step, so it can't be
 * forgotten. Returns false when it was cancelled before; throws `MoveRefused` when it is too late.
 */
export async function cancelOrder(
  container: MedusaContainer,
  orderId: string,
  { actor, code, note = null, onlyFrom }: Cancel,
): Promise<boolean> {
  const cartId = (await orderOpsOf(sqlFrom(container), orderId))?.cartId
  if (!cartId) return false
  return withCartLock(container, cartId, async () => {
    const order = (await orderOpsOf(sqlFrom(container), orderId)) as OrderOps
    // It may have become an order a moment ago, and stopped before Medusa's part was done
    if (order.holdId && order.placedAt) await announceOrder(container, order.holdId)
    const cancelled = await inTransaction(container, async (sql) => {
      await sql("select id from order_ops where order_id = ? for update", [orderId])
      if (onlyFrom && (await orderOpsOf(sql, orderId))?.status !== onlyFrom) return false
      const reason = note ? `${code}: ${note}` : code
      if (!(await OrderOpsService.transition(sql, orderId, "cancelled", { actor, reason }))) {
        return false
      }
      await sql("insert into order_cancellation (id, order_id, code, note) values (?, ?, ?, ?)", [
        letterId("ocan"),
        orderId,
        code,
        note,
      ])
      await rejectWaiting(sql, orderId, {
        by: actor.id ?? actor.type,
        reason: "The order was cancelled, so everything goes back",
      })
      const payment = order.holdId ? await acceptedPayment(sql, order.holdId) : undefined
      if (payment) {
        const { paymentId } = payment
        await requestRefund(sql, { reason: "order_cancelled", paymentId, orderId })
      }
      // Store credit that was used is there again at once
      const credit = creditPayment(orderId)
      if (await balanceOf(sql, credit)) {
        await requestRefund(sql, { reason: "order_cancelled", paymentId: credit, orderId })
      }
      return true
    })
    // What follows is done again by the minute job, should it stop here
    await finishCancellation(container, orderId).catch((error: unknown) => {
      loggerOf(container).error(`Cancelled order ${orderId} isn't finished: ${errorNote(error)}`)
    })
    return cancelled
  })
}

const loggerOf = (container: MedusaContainer) =>
  container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

const SAY = { by_customer: "by_you", not_confirmed: "not_confirmed", by_shop: "by_shop" } as const

/** Pieces, Medusa's order, messages. Every step may be done twice. */
async function finishCancellation(container: MedusaContainer, orderId: string): Promise<void> {
  const sql = sqlFrom(container)
  const [due] = await sql<{ code: CancelCode }>(
    "select code from order_cancellation where order_id = ? and finished_at is null",
    [orderId],
  )
  const order = due && (await orderOpsOf(sql, orderId))
  if (!order) return
  const lines = order.holdId ? await linesOfHold(sql, order.holdId) : []
  await withStockLocks(
    container,
    lines.map(({ itemId }) => itemId),
    () => freeLines(container, lines),
  )
  const [open] = await sql(`select 1 from "order" where id = ? and status <> 'canceled'`, [orderId])
  // Coupons ask Medusa's status: from here on this one can be used again
  if (open) await container.resolve(Modules.ORDER).cancel(orderId)

  const contact = await contactOfOrder(sql, orderId)
  const { refund, credit } = await refundsOf(sql, orderId)
  if (contact) {
    await tellCustomer(container, contact, {
      event: ORDER_CANCELLED,
      template: "order_cancelled",
      params: {
        name: callName(contact.name),
        number: contact.number,
        reason: SAY[due.code],
        refund_paise: refund?.amountPaise ?? 0,
        credit_paise: credit?.amountPaise ?? 0,
      },
      key: `order-cancelled:${order.holdId}`,
      orderId,
    })
  }
  if (refund) {
    await alertOwner(loggerOf(container), {
      severity: "info",
      key: `order:cancel-refund:${orderId}`,
      title: `Order ${contact?.number ?? orderId} was cancelled: the money goes back`,
      details: refundHint(refund.paymentId, refund.amountPaise),
    })
  }
  await emit(container, ORDER_CANCELLED, orderId)
  await sql(
    "update order_cancellation set finished_at = now(), updated_at = now() where order_id = ? and finished_at is null",
    [orderId],
  )
}

async function refundsOf(sql: Sql, orderId: string) {
  const rows = await sql<{ paymentId: string; amountPaise: Paise }>(
    `select payment_id as "paymentId", amount_paise::float8 as "amountPaise" from refund_request where order_id = ? and reason = 'order_cancelled'`,
    [orderId],
  )
  return {
    refund: rows.find(({ paymentId }) => !isCredit(paymentId)),
    credit: rows.find(({ paymentId }) => isCredit(paymentId)),
  }
}

/** Every minute: cancelled orders that stopped halfway. Usually there are none. Returns how many were finished. */
export async function finishCancellations(
  container: MedusaContainer,
  { stopAt = Date.now() + 10_000 } = {},
): Promise<number> {
  const sql = sqlFrom(container)
  const rows = await sql<{ id: string; cart: string }>(
    `select c.order_id as id, s.cart_id as cart from order_cancellation c join order_ops s on s.order_id = c.order_id
     where c.finished_at is null and c.created_at <= now() - interval '1 minute' order by c.updated_at limit 20`,
  )
  let finished = 0
  for (const { id, cart } of rows) {
    if (Date.now() >= stopAt) break
    try {
      await withCartLock(container, cart, () => finishCancellation(container, id))
      finished += 1
    } catch (error) {
      if (error instanceof LockBusy) continue
      loggerOf(container).error(`Cancelled order ${id} isn't finished: ${errorNote(error)}`)
      // To the back of the queue: one that never works mustn't hold up the others
      await sql(
        "update order_cancellation set updated_at = now() where order_id = ? and finished_at is null",
        [id],
      )
    }
  }
  return finished
}
