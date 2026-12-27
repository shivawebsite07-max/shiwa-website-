/** GET /admin/tax-documents/export?month=2026-12&sheet=invoices: a sheet for the accountant, or all of them as a ZIP (Task 8.2; AD-05, AD-10). No names. */
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { MONTH, sheetFileName, SHEET_NAMES, SHEETS } from "../../../../invoicing/exports"
import { sqlFrom } from "../../../../lib/db"
import { zip } from "../../../../lib/zip"
import { parse } from "../../../_lib"

const querySchema = z.strictObject({
  month: z.string().regex(MONTH, "must be a month such as 2026-12"),
  sheet: z.enum(SHEET_NAMES as [string, ...string[]]).optional(),
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { month, sheet } = parse(querySchema, req.query)
  const sql = sqlFrom(req.scope)
  res.setHeader("Cache-Control", "no-store")
  const only = SHEET_NAMES.find((name) => name === sheet)
  if (only) {
    const text = await SHEETS[only](sql, month)
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="${sheetFileName(only, month)}"`)
    res.send(text)
    return
  }
  res.setHeader("Content-Type", "application/zip")
  res.setHeader("Content-Disposition", `attachment; filename="shiva-jewel-gst-${month}.zip"`)
  const entries = SHEET_NAMES.map((name) => ({
    name: sheetFileName(name, month),
    read: async () => Buffer.from(await SHEETS[name](sql, month)),
  }))
  await pipeline(Readable.from(zip(entries)), res)
}
