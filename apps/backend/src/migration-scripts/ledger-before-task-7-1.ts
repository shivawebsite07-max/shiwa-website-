/**
 * Runs once, after the migrations (Task 7.1; ADR 0034): the ledger rows for what happened before. Until then only payments that became an
 * order were in the ledger. Now also those that came twice, too late or for no order, cash that a courier has, and refunds that the
 * owner had sent by hand. Running it again changes nothing.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type { Snapshot } from "../checkout/snapshot"
import { LedgerService } from "../ledger/service"
import { inTransaction, sqlFrom } from "../lib/db"

export default async function ledgerBefore({ container }: { container: MedusaContainer }) {
  const sql = sqlFrom(container)
  let written = 0
  const payments = await sql<{
    paymentId: string
    orderId: string | null
    amountPaise: number
    occurredAt: Date
  }>(
    `select payment_id as "paymentId", order_id as "orderId", amount_paise::float8 as "amountPaise", created_at as "occurredAt"
     from gateway_payment g where currency = 'INR' and amount_paise > 0
       and not exists (select 1 from payment_balance b where b.payment_id = g.payment_id) order by created_at, id`,
  )
  for (const payment of payments) {
    if (await inTransaction(container, (tx) => LedgerService.capture(tx, payment))) written += 1
  }
  const cash = await sql<{ orderId: string; snapshot: Snapshot; occurredAt: Date }>(
    `select s.order_id as "orderId", a.snapshot, min(h.created_at) as "occurredAt" from order_ops s
     join checkout_attempt a on a.id = s.attempt_id join order_ops_history h on h.order_id = s.order_id and h.to_status = 'delivered'
     where s.payment_method = 'cod' and not exists (select 1 from payment_balance b where b.payment_id = 'cod:' || s.order_id)
     group by s.order_id, a.snapshot`,
  )
  for (const { orderId, snapshot, occurredAt } of cash) {
    const entry = { orderId, amountPaise: snapshot.grand_total_paise, occurredAt }
    if (await inTransaction(container, (tx) => LedgerService.cashCollected(tx, entry))) written += 1
  }
  const sent = await sql<{
    refundId: string
    paymentId: string
    orderId: string | null
    amountPaise: number
    reference: string
    occurredAt: Date
    who: string | null
  }>(
    `select id as "refundId", payment_id as "paymentId", order_id as "orderId", amount_paise::float8 as "amountPaise",
       gateway_refund_id as reference, done_at as "occurredAt", done_by as who
     from refund_request r where status in ('done', 'completed') and gateway_refund_id is not null
       and not exists (select 1 from money_ledger l where l.refund_id = r.id) order by done_at, id`,
  )
  for (const { who, ...refund } of sent) {
    const entry = { ...refund, by: who ? { user: who } : ("system" as const), held: false }
    if (await inTransaction(container, (tx) => LedgerService.refunded(tx, entry))) written += 1
  }
  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    .info(`Ledger: ${written} rows written for what happened before Task 7.1`)
}
