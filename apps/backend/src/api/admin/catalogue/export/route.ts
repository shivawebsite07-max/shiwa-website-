/** GET /admin/catalogue/export: all products as a sheet that can be imported again (Task 3.3, AD-01). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { exportSheet } from "../../../../catalogue/import/report"
import { parse } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const sheet = await exportSheet(req.scope)
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="shiva-jewel-catalogue-${day}.csv"`)
  res.setHeader("Cache-Control", "no-store")
  res.send(sheet)
}
