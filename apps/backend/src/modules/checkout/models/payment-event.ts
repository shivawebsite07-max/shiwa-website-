import { model } from "@medusajs/framework/utils"

/**
 * One webhook of the payment gateway (Task 6.3, ADR 0024, section 4), and the list of work: rows that are "open" wait for
 * src/checkout/process-event.ts. The message itself isn't kept, because it holds the customer's email, phone and UPI id.
 */
export const PaymentEvent = model.define(
  { name: "paymentEvent", tableName: "payment_event" },
  {
    id: model.id({ prefix: "payevt" }).primaryKey(),
    provider: model.text(),
    /** The gateway's, or "sha256:" and the hash of the message. Unique with the provider (migration) */
    event_id: model.text(),
    type: model.text(),
    payload_hash: model.text(),
    payment_id: model.text().nullable(),
    gateway_order_id: model.text().nullable(),
    refund_id: model.text().nullable(),
    dispute_id: model.text().nullable(),
    /** As the message says, only to show. BIGINT in the migration */
    amount_paise: model.number().nullable(),
    /** When it happened at the gateway. "created_at" is when it reached us */
    event_created_at: model.dateTime().nullable(),
    status: model.enum(["open", "done", "failed"]).default("open"),
    /** What came out of it, e.g. "noted" or "mismatch" */
    result: model.text().nullable(),
    attempts: model.number().default(0),
    next_try_at: model.dateTime().nullable(),
    processed_at: model.dateTime().nullable(),
    last_error: model.text().nullable(),
  },
)
