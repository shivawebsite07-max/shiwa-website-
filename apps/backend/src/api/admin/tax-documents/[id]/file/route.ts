/** GET /admin/tax-documents/:id/file: leads to the PDF of an invoice or credit note, by a link that ends after a few minutes (Task 8.2; AD-05) */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { documentLink } from "../../../../../invoicing/files"
import { sqlFrom } from "../../../../../lib/db"
import { noQuery } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const url = await documentLink(sqlFrom(req.scope), String(req.params.id))
  if (!url) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "There is no PDF of this document yet. It is made within a few minutes.",
    )
  }
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.redirect(303, url)
}
