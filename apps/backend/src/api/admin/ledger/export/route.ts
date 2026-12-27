/** GET /admin/ledger/export?month=2026-12: the month as a sheet for the accountant (Task 7.1). It has no names, phones or addresses. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { monthSheet } from "../../../../ledger/queries"
import { sqlFrom } from "../../../../lib/db"
import { parse } from "../../../_lib"

const querySchema = z.strictObject({
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, "must be a month such as 2026-12"),
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { month } = parse(querySchema, req.query)
  const sheet = await monthSheet(sqlFrom(req.scope), month)
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="shiva-jewel-ledger-${month}.csv"`)
  res.setHeader("Cache-Control", "no-store")
  res.send(sheet)
}
