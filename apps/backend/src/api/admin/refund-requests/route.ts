/** GET /admin/refund-requests?status=requested: money that must go back to customers (Task 6.6). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { listRefunds } from "../../../orders/open-points"
import { pageOf, parse } from "../../_lib"

const querySchema = z.strictObject({
  status: z.enum(["requested", "done", "all"]).default("requested"),
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { status, ...page } = parse(querySchema, req.query)
  res.json({ refund_requests: await listRefunds(sqlFrom(req.scope), status, page) })
}
