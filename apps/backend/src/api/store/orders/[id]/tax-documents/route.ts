/** GET /store/orders/:id/tax-documents: the invoice of an order and its credit notes (Task 8.2; OP-03, AC-05, TR-01). guardOwnership has checked the order. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { documentsWithFiles } from "../../../../../invoicing/files"
import { sqlFrom } from "../../../../../lib/db"
import { noQuery } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const documents = await documentsWithFiles(sqlFrom(req.scope), String(req.params.id))
  res.json({
    documents: documents.map(({ id, kind, number_text, issued_at, total_paise, ready }) => ({
      id,
      kind,
      number: number_text,
      issued_at,
      total_paise,
      ready,
    })),
  })
}
