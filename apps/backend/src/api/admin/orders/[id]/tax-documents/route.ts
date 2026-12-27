/** GET /admin/orders/:id/tax-documents: the invoice of an order, its credit notes, and whether its parcel needs an e-way bill (Task 8.2; OP-03; PRD §20) */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { needsEwayBill } from "../../../../../invoicing/eway"
import { documentsWithFiles } from "../../../../../invoicing/files"
import { sqlFrom } from "../../../../../lib/db"
import { noQuery } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  res.setHeader("Cache-Control", "no-store")
  const [sql, id] = [sqlFrom(req.scope), String(req.params.id)]
  res.json({
    documents: await documentsWithFiles(sql, id),
    needs_eway_bill: await needsEwayBill(sql, id),
  })
}
