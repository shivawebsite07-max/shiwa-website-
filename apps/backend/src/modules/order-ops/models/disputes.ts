import { model } from "@medusajs/framework/utils"

/**
 * A customer's bank wants a payment back (Task 7.5; PRD §11 "Chargebacks"; ADR 0038). How Razorpay shows it now, and what we have done about it.
 * Written only by src/disputes. Holds nothing about a person.
 */
export const PaymentDispute = model.define(
  { name: "paymentDispute", tableName: "payment_dispute" },
  {
    id: model.id({ prefix: "pdis" }).primaryKey(),
    /** Razorpay's id, "disp_…" */
    dispute_id: model.text(),
    payment_id: model.text(),
    order_id: model.text().nullable(),
    amount_paise: model.number(),
    currency: model.text(),
    /** Razorpay's words: fraud, retrieval, chargeback, pre_arbitration, arbitration */
    phase: model.text(),
    reason_code: model.text().nullable(),
    reason: model.text().nullable(),
    status: model.enum(["open", "under_review", "won", "lost", "closed"]),
    /** The last moment for an answer */
    respond_by: model.dateTime().nullable(),
    opened_at: model.dateTime(),
    /** Set aside in `payment_balance`, so that it can't go back a second time */
    held_paise: model.number().default(0),
    /** What Razorpay has taken from us so far. The same as in the ledger */
    deducted_paise: model.number().default(0),
    /** The status that the owner has heard of */
    told_status: model.text().nullable(),
    ended_at: model.dateTime().nullable(),
  },
)

/** One line of what Razorpay has paid into our bank account (Task 7.5; PRD §10, §11). Never changed. */
export const SettlementItem = model.define(
  { name: "settlementItem", tableName: "settlement_item" },
  {
    id: model.id({ prefix: "sitm" }).primaryKey(),
    /** Razorpay's id of the payment, refund or correction. It is paid out once */
    entity_id: model.text(),
    /** payment, refund, adjustment, transfer */
    type: model.text(),
    settlement_id: model.text(),
    /** The bank's number of the payout */
    utr: model.text().nullable(),
    settled_at: model.dateTime(),
    payment_id: model.text().nullable(),
    dispute_id: model.text().nullable(),
    amount_paise: model.number(),
    credit_paise: model.number(),
    debit_paise: model.number(),
    /** With the GST on it */
    fee_paise: model.number(),
    fee_gst_paise: model.number(),
  },
)
