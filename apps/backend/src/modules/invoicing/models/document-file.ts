import { model } from "@medusajs/framework/utils"

/** The PDF of an invoice or a credit note (Task 8.2; ADR 0041). There from the first try on; the file is in the storage once `made_at` is set. */
export const TaxDocumentFile = model.define(
  { name: "taxDocumentFile", tableName: "tax_document_file" },
  {
    id: model.id({ prefix: "tdoc" }).primaryKey(),
    kind: model.enum(["invoice", "credit_note"]),
    /** Of `invoice` or `credit_note` */
    document_id: model.text().unique(),
    order_id: model.text(),
    /** In the private bucket. Random, so that nobody finds one file from another */
    object_key: model.text().unique(),
    tries: model.number().default(1),
    next_try_at: model.dateTime(),
    made_at: model.dateTime().nullable(),
    /** `invoice.ready` or `credit_note.ready` was sent */
    announced_at: model.dateTime().nullable(),
  },
)

/** The accountant's files of a month were sent, or are being tried (AD-05) */
export const GstMonthMail = model.define(
  { name: "gstMonthMail", tableName: "gst_month_mail" },
  {
    id: model.id({ prefix: "gstm" }).primaryKey(),
    /** "2026-12" */
    month: model.text().unique(),
    tries: model.number().default(1),
    next_try_at: model.dateTime(),
    sent_at: model.dateTime().nullable(),
  },
)
