/** GET /store/search/suggest?q=jhu: up to 6 products and 3 categories while typing (SR-01). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { LISTING_TAG } from "../../../../catalogue/events"
import { PostgresSearchProvider } from "../../../../catalogue/postgres-search"
import { sqlFrom } from "../../../../lib/db"
import { cachePublicly, parse, salesChannels } from "../../../_lib"

const querySchema = z.object({ q: z.string().trim().min(2).max(100) }).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { q } = parse(querySchema, req.query)
  const answer = await new PostgresSearchProvider(sqlFrom(req.scope)).suggest(q, salesChannels(req))
  cachePublicly(req, res, [LISTING_TAG])
  res.json(answer)
}
