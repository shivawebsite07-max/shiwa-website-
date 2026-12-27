/** GET /admin/return-requests?status=open: the queue of returns (Task 7.4; AD-06). Oldest first. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { listReturns } from "../../../returns/decide"
import { pageOf, parse } from "../../_lib"

const querySchema = z.strictObject({
  status: z
    .enum(["open", "all", "requested", "approved", "rejected", "received", "checked", "settled"])
    .default("open"),
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const filter = parse(querySchema, req.query)
  const { limit, offset } = filter
  res.json({ ...(await listReturns(sqlFrom(req.scope), filter)), limit, offset })
}
