/**
 * What a person must look at in the checkout, and money that must go back (Task 6.6; PRD §10 rows 1 to 3; ADR 0028). The pages come in Phase
 * 11. Until Task 7.2 the owner sends refunds in Razorpay's dashboard and enters them here; Razorpay is asked whether it is true.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { LedgerService } from "../ledger/service"
import { inTransaction, sqlFrom, type Sql } from "../lib/db"
import type { RazorpayClient } from "../lib/razorpay"

const EXCEPTION = `id, type, reference, order_id, cart_id, amount_paise::float8 as amount_paise, state, resolved_at, resolved_by, note, created_at`
const REFUND = `id, reason, payment_id, order_id, amount_paise::float8 as amount_paise, status, done_at, done_by, gateway_refund_id, created_at`

export type Page = { limit: number; offset: number }

export const listExceptions = (sql: Sql, state: "open" | "resolved" | "all", page: Page) =>
  sql(
    `select ${EXCEPTION} from checkout_exception where ? in (state, 'all') order by created_at desc, id limit ? offset ?`,
    [state, page.limit, page.offset],
  )

export const listRefunds = (sql: Sql, status: "requested" | "done" | "all", page: Page) =>
  sql(
    `select ${REFUND} from refund_request where ? in (status, 'all') order by created_at desc, id limit ? offset ?`,
    [status, page.limit, page.offset],
  )

/** Null for an unknown one. Once resolved it stays as it is: the first note counts. */
export async function resolveException(sql: Sql, id: string, by: string, note: string) {
  await sql(
    `update checkout_exception set state = 'resolved', resolved_at = now(), resolved_by = ?, note = ?, updated_at = now()
     where id = ? and state = 'open'`,
    [by, note, id],
  )
  const [row] = await sql(`select ${EXCEPTION} from checkout_exception where id = ?`, [id])
  return row ?? null
}

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

/** The owner has sent the money back in Razorpay's dashboard. Null for an unknown request. */
export async function markRefundDone(
  container: MedusaContainer,
  client: RazorpayClient,
  id: string,
  { by, refundId }: { by: string; refundId: string },
) {
  const sql = sqlFrom(container)
  type Row = {
    payment_id: string
    order_id: string | null
    amount_paise: number
    status: string
    gateway_refund_id: string | null
  }
  const read = async () =>
    (await sql<Row>(`select ${REFUND} from refund_request where id = ?`, [id]))[0]
  const request = await read()
  if (!request) return null
  if (request.status === "done") {
    if (request.gateway_refund_id === refundId) return request
    throw refuse("This refund was entered before, with another id.")
  }
  const { amount_refunded } = await client.payment(request.payment_id)
  const [asked] = await sql<{ paise: number }>(
    `select sum(amount_paise)::float8 as paise from refund_request where payment_id = ? and (id = ? or status = 'done')`,
    [request.payment_id, id],
  )
  if ((amount_refunded ?? 0) < (asked?.paise ?? 0)) {
    throw refuse(
      "Razorpay hasn't sent back the whole amount for this payment. Please refund it in Razorpay's dashboard first.",
    )
  }
  await inTransaction(container, async (tx) => {
    const changed = await tx(
      `update refund_request set status = 'done', done_at = now(), done_by = ?, gateway_refund_id = ?, updated_at = now()
       where id = ? and status = 'requested' returning id`,
      [by, refundId, id],
    )
    if (changed.length === 0) return
    await LedgerService.refunded(tx, {
      paymentId: request.payment_id,
      orderId: request.order_id,
      refundId: id,
      amountPaise: request.amount_paise,
      reference: refundId,
      by: { user: by },
      occurredAt: new Date(),
      held: false,
    })
  })
  return (await read()) ?? null
}
