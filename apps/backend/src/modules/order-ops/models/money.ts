import { model } from "@medusajs/framework/utils"

import { LEDGER_TYPES } from "../../../ledger/types"

/**
 * Every movement of money is one row, never changed or deleted (PRD §11, rule 5; Task 7.1; ADR 0034). A mistake is corrected with a row the
 * other way. Written only through LedgerService (src/ledger).
 */
export const MoneyLedger = model.define(
  { name: "moneyLedger", tableName: "money_ledger" },
  {
    id: model.id({ prefix: "mled" }).primaryKey(),
    type: model.enum([...LEDGER_TYPES]),
    /** "+" or "-" (a CHECK in the migration). What each type normally has: src/ledger/types.ts */
    direction: model.text(),
    /** Whole paise, BIGINT in the migration, always above zero: the direction says which way */
    amount_paise: model.number(),
    currency: model.text().default("INR"),
    order_id: model.text().nullable(),
    /** Razorpay's payment id, "cod:<order id>" for cash from the courier, or "credit:<order id>" for store credit */
    payment_id: model.text().nullable(),
    /** Our own refund request */
    refund_id: model.text().nullable(),
    /** Whose store credit it is */
    customer_id: model.text().nullable(),
    /** Whoever else knows this movement: Razorpay's id, a UTR, a courier's invoice. Unique per type, so nothing is counted twice */
    reference: model.text(),
    created_by: model.enum(["user", "system"]),
    created_by_id: model.text().nullable(),
    /** Needed for an adjustment and for a correction */
    reason: model.text().nullable(),
    /** What it was written together with, for example one run of the settlement import */
    correlation_id: model.text().nullable(),
    /** The row that this one takes back */
    reverses: model.text().nullable(),
    occurred_at: model.dateTime(),
    /** Only for issued store credit: what is left of it then ends. Null: never */
    expires_at: model.dateTime().nullable(),
  },
)

/**
 * What became of the money of one payment. The database refuses to give back more than came in (T36). Changed only by LedgerService,
 * together with the row in the ledger.
 */
export const PaymentBalance = model.define(
  { name: "paymentBalance", tableName: "payment_balance" },
  {
    /** As in the ledger */
    payment_id: model.text().primaryKey(),
    order_id: model.text().nullable(),
    captured_paise: model.number(),
    /** On its way back: sent, but not confirmed yet */
    refund_pending_paise: model.number().default(0),
    refunded_paise: model.number().default(0),
    /** Given back as store credit. Otherwise somebody could get credit and money for the same payment */
    credited_paise: model.number().default(0),
    /** A customer's bank wants it back: set aside until that is decided, and for good when it is lost (Task 7.5) */
    disputed_paise: model.number().default(0),
  },
)

/** The last invoice number of a series, for example "26-27". Only the database raises it, together with an invoice number. */
export const InvoiceSeries = model.define(
  { name: "invoiceSeries", tableName: "invoice_series" },
  {
    id: model.id({ prefix: "iser" }).primaryKey(),
    series: model.text(),
    last_number: model.number().default(0),
  },
)

/** The number that an order's invoice has or will have (Task 8.1 makes the invoice). No gaps, never changed. */
export const InvoiceNumber = model.define(
  { name: "invoiceNumber", tableName: "invoice_number" },
  {
    id: model.id({ prefix: "inum" }).primaryKey(),
    order_id: model.text(),
    series: model.text(),
    /** Set by the database */
    number: model.number(),
  },
)
