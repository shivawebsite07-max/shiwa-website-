/** What the owner writes into the ledger (Task 7.1; ADR 0034): cash that a courier paid out, and adjustments. */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { inTransaction, type Sql } from "../lib/db"
import { letterId } from "../lib/letter-id"
import type { Paise } from "../lib/money"
import { orderMoney } from "./queries"
import { balanceOf, LedgerService } from "./service"
import { cashPayment, type Direction } from "./types"

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/** The same reference with something else in it is a mistake, not a repeat */
async function assertSame(
  sql: Sql,
  type: "adjustment" | "cod_remitted",
  reference: string,
  { amountPaise, direction }: { amountPaise: Paise; direction: Direction },
): Promise<void> {
  const [row] = await sql(
    "select 1 from money_ledger where type = ? and reference = ? and amount_paise = ? and direction = ?",
    [type, reference, amountPaise, direction],
  )
  if (!row) throw refuse(`"${reference}" was used before, with another amount.`)
}

export type Remittance = {
  /** The bank's number of the transfer */
  utr: string
  receivedAt: Date
  orders: { orderId: string; amountPaise: Paise }[]
}

/**
 * The courier has paid out cash for these orders: all of them are written, or none. The amounts are what the customers paid; what the courier
 * keeps for itself is a charge of its own. Returns how many were new. Task 9.3 calls this with Shiprocket's list.
 */
export const recordRemittance = (
  container: MedusaContainer,
  { utr, receivedAt, orders }: Remittance,
  by: string,
): Promise<number> =>
  inTransaction(container, async (sql) => {
    const correlationId = letterId("remit")
    let added = 0
    // Always in the same order, so two lists at once can't wait for each other
    for (const { orderId, amountPaise } of [...orders].sort((a, b) =>
      a.orderId < b.orderId ? -1 : 1,
    )) {
      const cash = await balanceOf(sql, cashPayment(orderId), { lock: true })
      if (!cash) throw refuse(`Order ${orderId} isn't a delivered cash order.`)
      // A wrong amount that was taken back can be written again under the same number
      const [{ before } = { before: 0 }] = await sql<{ before: number }>(
        `select count(*)::int as before from money_ledger back join money_ledger first on first.id = back.reverses
         where first.type = 'cod_remitted' and first.order_id = ? and split_part(first.reference, ':', 1) = ?`,
        [orderId, utr],
      )
      const reference = [utr, orderId, ...(before > 0 ? [before + 1] : [])].join(":")
      const isNew = await LedgerService.post(sql, {
        type: "cod_remitted",
        orderId,
        paymentId: cashPayment(orderId),
        amountPaise,
        reference,
        by: { user: by },
        correlationId,
        occurredAt: receivedAt,
      })
      if (isNew) added += 1
      else await assertSame(sql, "cod_remitted", reference, { amountPaise, direction: "-" })
      if ((await orderMoney(sql, orderId)).courier_owes_paise < 0) {
        throw refuse(`For order ${orderId} that is more than the customer paid.`)
      }
    }
    return added
  })

export type Adjustment = {
  /** New for each adjustment, so a double tap writes one row */
  key: string
  direction: Direction
  amountPaise: Paise
  reason: string
  orderId?: string | undefined
  paymentId?: string | undefined
}
/** False: it was there already */
export const adjust = (
  container: MedusaContainer,
  { key, ...entry }: Adjustment,
  by: string,
): Promise<boolean> =>
  inTransaction(container, async (sql) => {
    const [order] = entry.orderId
      ? await sql("select 1 from order_ops where order_id = ?", [entry.orderId])
      : [true]
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order was not found")
    if (entry.paymentId && !(await balanceOf(sql, entry.paymentId))) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Payment was not found")
    }
    const added = await LedgerService.post(sql, {
      ...entry,
      type: "adjustment",
      reference: key,
      by: { user: by },
      occurredAt: new Date(),
    })
    if (!added) await assertSame(sql, "adjustment", key, entry)
    return added
  })
