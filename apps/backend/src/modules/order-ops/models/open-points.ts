import { model } from "@medusajs/framework/utils"

/**
 * Something in the checkout that a person should know or decide (Task 6.6; ADR 0024, 1.1). Holds ids only, nothing about a person.
 */
export const CheckoutException = model.define(
  { name: "checkoutException", tableName: "checkout_exception" },
  {
    id: model.id({ prefix: "cexc" }).primaryKey(),
    type: model.enum([
      "duplicate_payment",
      "paid_but_sold",
      "paid_too_late",
      "paid_coupon_used",
      "payment_mismatch",
      "unknown_payment",
      "order_total_differs",
    ]),
    /** What it is about, for example Razorpay's payment id. Once per type */
    reference: model.text(),
    order_id: model.text().nullable(),
    cart_id: model.text().nullable(),
    amount_paise: model.number().nullable(),
    state: model.enum(["open", "resolved"]).default("open"),
    resolved_at: model.dateTime().nullable(),
    resolved_by: model.text().nullable(),
    note: model.text().nullable(),
  },
)

/**
 * Money that must go back. TODO(Task 7.2): send it through Razorpay. Until then the owner does that in Razorpay's dashboard and enters the
 * refund's id here. The migration makes sure that never more than was paid is asked for.
 */
export const RefundRequest = model.define(
  { name: "refundRequest", tableName: "refund_request" },
  {
    id: model.id({ prefix: "rreq" }).primaryKey(),
    /** For Razorpay's idempotency header: only letters, digits, - and _ */
    key: model.text(),
    reason: model.enum([
      "duplicate_payment",
      "paid_but_sold",
      "paid_too_late",
      "paid_coupon_used",
      "order_cancelled",
    ]),
    provider: model.text(),
    payment_id: model.text(),
    order_id: model.text().nullable(),
    amount_paise: model.number(),
    status: model.enum(["requested", "done"]).default("requested"),
    done_at: model.dateTime().nullable(),
    done_by: model.text().nullable(),
    /** Razorpay's id of the refund */
    gateway_refund_id: model.text().nullable(),
  },
)
