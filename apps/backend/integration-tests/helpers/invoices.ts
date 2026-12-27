import type { MedusaContainer } from "@medusajs/framework/types"

import { issueInvoice } from "../../src/invoicing/issue"
import { creditNoteById, invoiceById, taxDocumentsOf } from "../../src/invoicing/read"
import { inTransaction, sqlFrom } from "../../src/lib/db"
import { OrderOpsService } from "../../src/orders/order-ops"

/** An order's invoice and credit notes, with their lines */
export async function documentsOf(container: MedusaContainer, orderId: string) {
  const sql = sqlFrom(container)
  const all = await taxDocumentsOf(sql, orderId)
  const invoice = all.find(({ kind }) => kind === "invoice")
  const notes = all.filter(({ kind }) => kind === "credit_note")
  return {
    invoice: invoice ? await invoiceById(sql, invoice.id) : null,
    notes: (await Promise.all(notes.map(({ id }) => creditNoteById(sql, id)))).flatMap(
      (note) => note ?? [],
    ),
  }
}

/** Copies of an order that is paid, each about to be confirmed. Real orders take a second each, and tests about numbers need a hundred */
export async function copyOrder(
  container: MedusaContainer,
  orderId: string,
  count: number,
  name = "copy",
): Promise<string[]> {
  const sql = sqlFrom(container)
  await sql(
    `insert into "order" select (jsonb_populate_record(o, jsonb_build_object('id', 'order_' || ? || n, 'display_id', 100000 + n))).*
     from "order" o, generate_series(1, ?::int) n where o.id = ?`,
    [name, count, orderId],
  )
  const rows = await sql<{ id: string }>(
    `insert into order_ops (id, order_id, cart_id, attempt_id, payment_method, status, review_reasons, actor_type)
     select 'ops_' || ? || n, 'order_' || ? || n, 'cart_' || ? || n, s.attempt_id, s.payment_method, 'pending_payment', '[]', 'system'
     from order_ops s, generate_series(1, ?::int) n where s.order_id = ? returning order_id as id`,
    [name, name, name, count, orderId],
  )
  return rows.map(({ id }) => id)
}

/** What the confirmation of a payment does in its last transaction */
export const countAsPaid = (container: MedusaContainer, orderId: string, at?: Date) =>
  inTransaction(container, async (sql) => {
    await OrderOpsService.transition(sql, orderId, "paid", { actor: { type: "webhook" } })
    await issueInvoice(sql, orderId, at && (() => at))
  })
