/** GET /store/search/popular: what other visitors searched for in the last 30 days (SR-04). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { popularSearches } from "../../../../catalogue/search-log"
import { sqlFrom } from "../../../../lib/db"
import { cachePublicly, parse } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const searches = await popularSearches(sqlFrom(req.scope), 8)
  cachePublicly(req, res, ["popular-searches"])
  res.json({ searches })
}
