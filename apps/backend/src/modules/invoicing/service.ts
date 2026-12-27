import { MedusaService } from "@medusajs/framework/utils"

import { CreditNote, CreditNoteLine, CreditNoteSeries } from "./models/credit-note"
import { GstMonthMail, TaxDocumentFile } from "./models/document-file"
import { Invoice, InvoiceLine } from "./models/invoice"

/** Owns the tables. Reading and writing are SQL statements in src/invoicing. */
class InvoicingModuleService extends MedusaService({
  Invoice,
  InvoiceLine,
  CreditNoteSeries,
  CreditNote,
  CreditNoteLine,
  TaxDocumentFile,
  GstMonthMail,
}) {}

export default InvoicingModuleService
