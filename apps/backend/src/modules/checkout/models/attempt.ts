import { model } from "@medusajs/framework/utils"

/**
 * One way to pay for a hold (Task 6.2, ADR 0024, 1.1): who asks for how much, and the Razorpay order made for it. The rules are
 * in the migration: one open and one accepted attempt per hold, and neither the amount nor the Razorpay order can change.
 * TODO(Task 6.4): `checkout_hold` with a foreign key from here, and the snapshot with its privacy rules.
 */
export const CheckoutAttempt = model.define(
  { name: "checkoutAttempt", tableName: "checkout_attempt" },
  {
    /** Also Razorpay's receipt, so at most 40 characters */
    id: model.id({ prefix: "att" }).primaryKey(),
    hold_id: model.text(),
    cart_id: model.text().index(),
    method: model.enum(["online", "cod"]),
    /** Null for cash */
    provider: model.text().nullable(),
    /** BIGINT in the migration, like every amount in our tables */
    amount_paise: model.number(),
    currency: model.text().default("INR"),
    /** Of the total that the customer has seen (ADR 0023) */
    version: model.text(),
    status: model.enum(["open", "superseded", "accepted"]).default("open"),
    gateway_order_id: model.text().nullable(),
    superseded_at: model.dateTime().nullable(),
  },
)
