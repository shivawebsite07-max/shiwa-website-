/**
 * GET /store/orders/:id/tax-documents/:document_id: a link to the PDF that ends after a few minutes (Task 8.2; PRD §12). guardOwnership has checked the
 * order, and that the document belongs to it.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { documentLink } from "../../../../../../invoicing/files"
import { sqlFrom } from "../../../../../../lib/db"
import { noQuery } from "../../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const url = await documentLink(sqlFrom(req.scope), String(req.params.document_id))
  res.json({ url })
}
