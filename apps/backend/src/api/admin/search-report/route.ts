/** GET /admin/search-report?days=30: top searches and searches that found nothing (SR-05, SR-06). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { searchReport } from "../../../catalogue/search-log"
import { sqlFrom } from "../../../lib/db"
import { parse } from "../../_lib"

const querySchema = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { days } = parse(querySchema, req.query)
  res.json({ days, ...(await searchReport(sqlFrom(req.scope), days)) })
}
