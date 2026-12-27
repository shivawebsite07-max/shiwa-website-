import { model } from "@medusajs/framework/utils"

import { REFUND_STATUSES, REFUND_TYPES, REFUND_WAYS } from "../../../refunds/rules"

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
      "paid_credit_used",
      "payment_mismatch",
      "unknown_payment",
      "order_total_differs",
      "refund_without_request",
      "settlement_unknown",
      "settlement_differs",
      "settlement_correction",
      "payment_not_settled",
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
 * Money that must go back: who asked, who agreed, and how it went (Tasks 6.6 and 7.2; PRD §11; ADR 0035). The migrations make sure that never
 * more than was paid is asked for, that nobody approves their own large refund, and that what was asked for never changes.
 */
export const RefundRequest = model.define(
  { name: "refundRequest", tableName: "refund_request" },
  {
    id: model.id({ prefix: "rreq" }).primaryKey(),
    /** Made with the request and sent with every try: only letters, digits, - and _ */
    key: model.text(),
    type: model.enum([...REFUND_TYPES]),
    reason: model.enum([
      "duplicate_payment",
      "paid_but_sold",
      "paid_too_late",
      "paid_coupon_used",
      "paid_credit_used",
      "order_cancelled",
      "returned",
      "undelivered",
      "goodwill",
    ]),
    note: model.text().nullable(),
    /** Who holds the money: "razorpay", "cash" (it came from the courier) or "store_credit" */
    provider: model.text(),
    /** How it goes back. Null: the customer of a cash order hasn't chosen yet */
    way: model.enum([...REFUND_WAYS]).nullable(),
    /** An order that was paid in two ways goes back in two. This row belongs to that one, which is approved for both */
    part_of: model.text().nullable(),
    /** Whose store credit it becomes */
    credit_customer_id: model.text().nullable(),
    /** As in the ledger */
    payment_id: model.text(),
    order_id: model.text().nullable(),
    amount_paise: model.number(),
    /** What the shop worked out. Another amount needs a reason */
    computed_amount_paise: model.number().nullable(),
    /** Pieces of the order that this money is for: [{ order_line_id, quantity }] */
    pieces: model.json(),
    /** Who must agree: src/refunds/rules.ts */
    approval: model.enum(["none", "one", "two"]),
    status: model.enum([...REFUND_STATUSES]).default("requested"),
    /** Null: the shop itself */
    requested_by: model.text().nullable(),
    approved_by: model.text().nullable(),
    approved_at: model.dateTime().nullable(),
    rejected_by: model.text().nullable(),
    rejected_at: model.dateTime().nullable(),
    reject_reason: model.text().nullable(),
    attempts: model.number().default(0),
    /** How often Razorpay said no */
    failures: model.number().default(0),
    /** Null: nothing to do, or a person must look */
    next_try_at: model.dateTime().nullable(),
    started_at: model.dateTime().nullable(),
    /** When it was first sent to Razorpay. From then on a refund there may be ours */
    sent_at: model.dateTime().nullable(),
    done_at: model.dateTime().nullable(),
    /** Only when somebody sent it by hand */
    done_by: model.text().nullable(),
    told_at: model.dateTime().nullable(),
    /** Razorpay's id of the refund */
    gateway_refund_id: model.text().nullable(),
    /** Those of this request that failed */
    failed_refund_ids: model.json(),
    /** The bank's number */
    utr: model.text().nullable(),
    /** For a cash order: who has compared the name of the account with the buyer's */
    payout_checked_by: model.text().nullable(),
    payout_checked_at: model.dateTime().nullable(),
    last_error: model.text().nullable(),
  },
)
