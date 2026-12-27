import { model } from "@medusajs/framework/utils"

/** The last credit note number of a financial year. Only the database raises it, together with a credit note. */
export const CreditNoteSeries = model.define(
  { name: "creditNoteSeries", tableName: "credit_note_series" },
  {
    id: model.id({ prefix: "cser" }).primaryKey(),
    series: model.text(),
    last_number: model.number().default(0),
  },
)

/**
 * What of an invoice was taken back (Task 8.1; AD-05, T20; PRD §20; ADR 0040): the only way to correct an invoice. Never changed. Who sold and who
 * bought is on its invoice. Written only by src/invoicing/credit-notes.ts.
 */
export const CreditNote = model.define(
  { name: "creditNote", tableName: "credit_note" },
  {
    id: model.id({ prefix: "crn" }).primaryKey(),
    /** Set by the database, without gaps */
    series: model.text(),
    number: model.number(),
    /** "CN/26-27/000001" */
    number_text: model.text(),
    issued_at: model.dateTime(),
    invoice_id: model.text(),
    order_id: model.text(),
    /** What it was written for, once: "refund:<id of the refund_request>", or "refused:<order id>" for a cash parcel that nobody paid for */
    source: model.text(),
    reason: model.enum(["cancelled", "returned", "undelivered", "refund", "goodwill"]),
    /** False: only money, and the GST of the invoice stays as it is. Then the taxable value and the tax are 0 */
    reduces_gst: model.boolean(),
    taxable_paise: model.number(),
    cgst_paise: model.number(),
    sgst_paise: model.number(),
    igst_paise: model.number(),
    tax_paise: model.number(),
    total_paise: model.number(),
    /** Of the total: goodwill that was paid before with a note of its own. What goes back now is the rest */
    goodwill_before_paise: model.number().default(0),
    total_in_words: model.text(),
  },
)

export const CreditNoteLine = model.define(
  { name: "creditNoteLine", tableName: "credit_note_line" },
  {
    id: model.id({ prefix: "crnl" }).primaryKey(),
    credit_note_id: model.text(),
    position: model.number(),
    /** Null only for money that doesn't change the GST */
    invoice_line_id: model.text().nullable(),
    description: model.text(),
    hsn_sac: model.text().nullable(),
    /** Pieces that came back or were never sent. 0: only a part of the price */
    quantity: model.number(),
    gst_rate_bp: model.number(),
    taxable_paise: model.number(),
    cgst_paise: model.number(),
    sgst_paise: model.number(),
    igst_paise: model.number(),
    tax_paise: model.number(),
    total_paise: model.number(),
  },
)
