import type { MedusaContainer } from "@medusajs/framework/types"

import { writeCreditNotes } from "../invoicing/credit-notes"
import { makeDocumentFiles } from "../invoicing/files"
import { writeMissingInvoices } from "../invoicing/issue"

const within = (seconds: number) => ({ stopAt: Date.now() + seconds * 1000 })

/** Every minute (Tasks 8.1 and 8.2): invoices that could not be written at once, credit notes for refunds that are done, and their PDFs. Two runs at once are harmless. */
export default async function taxDocuments(container: MedusaContainer): Promise<void> {
  await writeMissingInvoices(container, within(15))
  await writeCreditNotes(container, within(15))
  await makeDocumentFiles(container, within(20))
}

export const config = { name: "tax-documents", schedule: "* * * * *" }
