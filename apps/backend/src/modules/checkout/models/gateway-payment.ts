import { model } from "@medusajs/framework/utils"

/**
 * One payment at Razorpay and what became of it here (Task 6.5; ADR 0024, 1.1). The migration has the rules: each payment once, at most one
 * accepted payment per order, and nothing can be changed or deleted, except that an accepted one can turn out to be for sold pieces.
 */
export const GatewayPayment = model.define(
  { name: "gatewayPayment", tableName: "gateway_payment" },
  {
    id: model.id({ prefix: "gpay" }).primaryKey(),
    provider: model.text(),
    payment_id: model.text(),
    gateway_order_id: model.text().nullable(),
    attempt_id: model.text().nullable(),
    /** The hold and order that this payment is for */
    hold_id: model.text().nullable(),
    order_id: model.text().nullable(),
    /** BIGINT in the migration */
    amount_paise: model.number(),
    currency: model.text(),
    /** upi, card, … as Razorpay calls it */
    method: model.text().nullable(),
    outcome: model.enum([
      "accepted",
      "duplicate",
      "sold_out",
      "too_late",
      "coupon_used",
      "credit_used",
      "mismatch",
      "unknown",
    ]),
    /** When customer and owner were told that this money goes back */
    announced_at: model.dateTime().nullable(),
    /** Who told us first */
    source: model.enum(["webhook", "client_callback", "reconciliation", "timer"]),
  },
)
