/** GET /admin/disputes?state=undecided|decided|all&order_id=…: payments that a customer's bank wants back, for the owner (Task 7.5; PRD §11). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { listDisputes } from "../../../disputes/disputes"
import { sqlFrom } from "../../../lib/db"
import { pageOf, parse } from "../../_lib"

const querySchema = z.strictObject({
  state: z.enum(["undecided", "decided", "all"]).default("undecided"),
  order_id: z.string().min(1).max(80).optional(),
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { state, order_id, ...page } = parse(querySchema, req.query)
  res.json({ disputes: await listDisputes(sqlFrom(req.scope), { state, order_id }, page) })
}
