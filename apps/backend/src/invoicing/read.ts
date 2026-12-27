/** Invoices and credit notes as they were written (Task 8.1). Everything that shows, prints or exports them reads them here. */
import type { Sql } from "../lib/db"
import type { InvoiceDraft, InvoiceLineDraft, Seller, Party, TaxAmounts } from "./build"
import type { CreditLineDraft } from "./credit"
import type { CreditReason } from "./credit-notes"

/** BIGINT comes from the database as text, so amounts are read as numbers. They are whole paise, far below the largest exact number */
const amounts = (names: readonly string[], alias: string): string =>
  names.map((name) => `${alias}.${name}_paise::float8 as ${name}_paise`).join(", ")
const TAX = ["taxable", "cgst", "sgst", "igst", "tax", "total"]

export type Invoice = Omit<InvoiceDraft, "lines"> & {
  id: string
  order_id: string
  number_text: string
  issued_at: Date
  order_number: string
  ordered_at: Date
  buyer_gstin: string | null
  payment_method: "online" | "cod"
  tax_identity: "pan" | "form97" | null
  lines: InvoiceLineDraft[]
}

export async function invoiceById(sql: Sql, id: string): Promise<Invoice | null> {
  const [[invoice], lines] = await Promise.all([
    sql<Omit<Invoice, "lines">>(
      `select i.id, i.order_id, i.number_text, i.issued_at, i.order_number, i.ordered_at, i.seller, i.buyer, i.ship_to, i.buyer_gstin, i.place_of_supply,
         i.supply, i.payment_method, i.tax_identity, i.needs_eway_bill, i.total_in_words, ${amounts(["store_credit", "gross", "discount", ...TAX], "i")}
       from invoice i where i.id = ?`,
      [id],
    ),
    sql<InvoiceLineDraft>(
      `select l.position, l.kind, l.order_line_id, l.description, l.product_code, l.hsn_sac, l.quantity, l.gst_rate_bp,
         ${amounts(["unit_price", "gross", "discount", ...TAX], "l")} from invoice_line l where l.invoice_id = ? order by l.position`,
      [id],
    ),
  ])
  return invoice ? { ...invoice, lines } : null
}

export type CreditNote = TaxAmounts & {
  id: string
  order_id: string
  number_text: string
  issued_at: Date
  reason: CreditReason
  reduces_gst: boolean
  /** Of the total: goodwill that was paid before with a note of its own */
  goodwill_before_paise: number
  total_in_words: string
  /** The invoice that it belongs to, and what is copied from it */
  invoice: {
    number_text: string
    issued_at: Date
    order_number: string
    seller: Seller
    buyer: Party
    buyer_gstin: string | null
    place_of_supply: string
    supply: Invoice["supply"]
  }
  lines: CreditLineDraft[]
}

export async function creditNoteById(sql: Sql, id: string): Promise<CreditNote | null> {
  const [[note], lines] = await Promise.all([
    sql<Omit<CreditNote, "lines" | "invoice"> & CreditNote["invoice"] & Record<string, unknown>>(
      `select c.id, c.order_id, c.number_text, c.issued_at, c.reason, c.reduces_gst, c.total_in_words, ${amounts([...TAX, "goodwill_before"], "c")}, i.number_text as invoice_number,
         i.issued_at as invoice_date, i.order_number, i.seller, i.buyer, i.buyer_gstin, i.place_of_supply, i.supply
       from credit_note c join invoice i on i.id = c.invoice_id where c.id = ?`,
      [id],
    ),
    sql<CreditLineDraft>(
      `select l.invoice_line_id, l.description, l.hsn_sac, l.quantity, l.gst_rate_bp, ${amounts(TAX, "l")}
       from credit_note_line l where l.credit_note_id = ? order by l.position`,
      [id],
    ),
  ])
  if (!note) return null
  const { invoice_number, invoice_date, order_number, seller, buyer, buyer_gstin, ...rest } = note
  const { place_of_supply, supply, ...own } = rest
  return {
    ...own,
    invoice: {
      number_text: invoice_number as string,
      issued_at: invoice_date as Date,
      order_number,
      seller,
      buyer,
      buyer_gstin,
      place_of_supply,
      supply,
    },
    lines,
  }
}

export type TaxDocument = {
  id: string
  kind: "invoice" | "credit_note"
  number_text: string
  issued_at: Date
  total_paise: number
  /** Only for a credit note */
  reason: CreditReason | null
}
/** The invoice of an order and its credit notes, in the order of time */
export const taxDocumentsOf = (sql: Sql, orderId: string): Promise<TaxDocument[]> =>
  sql<TaxDocument>(
    `select id, 'invoice' as kind, number_text, issued_at, total_paise::float8 as total_paise, null as reason from invoice where order_id = ?
     union all select id, 'credit_note', number_text, issued_at, total_paise::float8, reason from credit_note where order_id = ?
     order by kind desc, issued_at, number_text`,
    [orderId, orderId],
  )
