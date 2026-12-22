/**
 * GET /store/search?q= (Task 3.6; SR-02, SR-03, T01, T02).
 * - A product code answers { redirect: { path } }.
 * - Anything else answers products, with synonyms and spelling mistakes understood.
 * Medusa's own POST /store/search (from the starter) stays as it is.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { PostgresSearchProvider } from "../../../catalogue/postgres-search"
import { logSearch } from "../../../catalogue/search-log"
import { sqlFrom } from "../../../lib/db"
import { parse, salesChannels, visitorHash } from "../../_lib"

const whole = z
  .string()
  .regex(/^\d{1,5}$/)
  .transform(Number)
const querySchema = z
  .object({
    q: z.string().trim().min(1).max(200),
    limit: whole.refine((v) => v >= 1 && v <= 48, "must be 1-48").default(24),
    offset: whole.default(0),
  })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { q, limit, offset } = parse(querySchema, req.query)
  const sql = sqlFrom(req.scope)
  const answer = await new PostgresSearchProvider(sql).search({
    query: q,
    salesChannelIds: salesChannels(req),
    limit,
    offset,
  })
  const found = answer.kind === "redirect" ? 1 : answer.total
  // The next pages of the same search are not new searches
  const searchId = offset === 0 ? await logSearch(sql, q, found, visitorHash(req)) : null
  // Every search is counted and holds its own id, so these answers are not cached
  res.setHeader("Cache-Control", "private, no-store")
  if (answer.kind === "redirect") {
    res.json({ redirect: answer.product, search_id: searchId })
    return
  }
  const { products, total, fuzzy } = answer
  res.json({ redirect: null, products, count: total, limit, offset, fuzzy, search_id: searchId })
}
