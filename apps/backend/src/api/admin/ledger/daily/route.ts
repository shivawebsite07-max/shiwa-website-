/** GET /admin/ledger/daily?from=2026-12-01&to=2026-12-31: sums per day and kind, days of India (Task 7.1). At most 92 days. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { dailyTotals } from "../../../../ledger/queries"
import { sqlFrom } from "../../../../lib/db"
import { parse } from "../../../_lib"

const DAY_MS = 24 * 60 * 60 * 1000
const querySchema = z
  .strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to, "The first day comes after the last one")
  .refine(
    ({ from, to }) => Date.parse(to) - Date.parse(from) < 92 * DAY_MS,
    "At most 92 days at once",
  )

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { from, to } = parse(querySchema, req.query)
  res.json({ daily_totals: await dailyTotals(sqlFrom(req.scope), from, to) })
}
