/** GET /admin/tax-documents?month=2026-12: the invoices and credit notes of a month, newest first (Task 8.2; AD-05, AD-10). No names. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { documentsOfMonth, MONTH } from "../../../invoicing/exports"
import { sqlFrom } from "../../../lib/db"
import { parse } from "../../_lib"

const querySchema = z.strictObject({
  month: z.string().regex(MONTH, "must be a month such as 2026-12"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { month, ...page } = parse(querySchema, req.query)
  res.setHeader("Cache-Control", "no-store")
  res.json(await documentsOfMonth(sqlFrom(req.scope), month, page))
}
