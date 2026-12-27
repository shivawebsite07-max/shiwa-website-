import { model } from "@medusajs/framework/utils"

/**
 * The GST invoice of an order (Task 8.1; AD-05, OP-03; PRD §20; ADR 0040). Written once and never changed, whatever becomes of the order, the
 * shop's settings or the customer's account: it has its own copy of everything. Written only by `issueInvoice()` (src/invoicing).
 */
export const Invoice = model.define(
  { name: "invoice", tableName: "invoice" },
  {
    id: model.id({ prefix: "inv" }).primaryKey(),
    order_id: model.text(),
    /** As in `invoice_number`, which counts them: "26-27" and 1 */
    series: model.text(),
    number: model.number(),
    /** "SJ/26-27/000001" */
    number_text: model.text(),
    /** The date on the invoice is this moment in India */
    issued_at: model.dateTime(),
    /** What the customer calls the order: "SJ1024" */
    order_number: model.text(),
    ordered_at: model.dateTime(),
    /** { name, address, gstin, state_code, state } from the shop's settings on that day */
    seller: model.json(),
    /** { name, address, city, state, postal_code }. Who buys. Kept for the tax law, also after "Delete my data" (ADR 0017) */
    buyer: model.json(),
    /** Only when the parcel goes to somebody else */
    ship_to: model.json().nullable(),
    /** For later: the shop sells to people, not to companies (decision 17) */
    buyer_gstin: model.text().nullable(),
    /** GST code of the state the parcel goes to */
    place_of_supply: model.text(),
    supply: model.enum(["intra_state", "inter_state"]),
    payment_method: model.enum(["online", "cod"]),
    /** The part that store credit has paid */
    store_credit_paise: model.number().default(0),
    /** Orders above ₹2 lakh: the shop has the PAN, or the buyer said they have none. Never the PAN itself */
    tax_identity: model.enum(["pan", "form97"]).nullable(),
    /** Worth more than the limit: the parcel needs an e-way bill */
    needs_eway_bill: model.boolean().default(false),
    gross_paise: model.number(),
    discount_paise: model.number(),
    taxable_paise: model.number(),
    cgst_paise: model.number(),
    sgst_paise: model.number(),
    igst_paise: model.number(),
    tax_paise: model.number(),
    total_paise: model.number(),
    total_in_words: model.text(),
  },
)

/** One line of an invoice, with the GST exactly as it was saved with the order */
export const InvoiceLine = model.define(
  { name: "invoiceLine", tableName: "invoice_line" },
  {
    id: model.id({ prefix: "invl" }).primaryKey(),
    invoice_id: model.text(),
    position: model.number(),
    kind: model.enum(["product", "shipping", "gift_wrap", "cod_fee"]),
    /** The line of the order, only for a product */
    order_line_id: model.text().nullable(),
    description: model.text(),
    product_code: model.text().nullable(),
    hsn_sac: model.text(),
    quantity: model.number(),
    /** With GST, before any discount, as in the shop */
    unit_price_paise: model.number(),
    gross_paise: model.number(),
    discount_paise: model.number(),
    taxable_paise: model.number(),
    gst_rate_bp: model.number(),
    cgst_paise: model.number(),
    sgst_paise: model.number(),
    igst_paise: model.number(),
    tax_paise: model.number(),
    total_paise: model.number(),
  },
)
