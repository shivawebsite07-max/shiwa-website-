import { model } from "@medusajs/framework/utils"

/**
 * Every movement of money is one row, never changed or deleted (PRD §11, rule 5). Task 6.5 writes the captured payments; Task 7.1 adds the
 * other kinds.
 */
export const MoneyLedger = model.define(
  { name: "moneyLedger", tableName: "money_ledger" },
  {
    id: model.id({ prefix: "mled" }).primaryKey(),
    type: model.enum(["payment_captured"]),
    /** Whole paise, BIGINT in the migration. Positive: to us */
    amount_paise: model.number(),
    currency: model.text().default("INR"),
    order_id: model.text().nullable(),
    /** Unique per type, so nothing is counted twice: here Razorpay's payment id */
    reference: model.text(),
    occurred_at: model.dateTime(),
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
