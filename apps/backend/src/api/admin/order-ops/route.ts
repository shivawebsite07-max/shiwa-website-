/** GET /admin/order-ops: orders with our own status, newest first (Task 6.5). `to_check=true` is the list of AD-17. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { listOrderOps } from "../../../orders/for-staff"
import { STATUSES } from "../../../orders/moves"
import { pageOf, parse } from "../../_lib"

const querySchema = z.strictObject({
  status: z.enum(STATUSES).optional(),
  to_check: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const filter = parse(querySchema, req.query)
  res.json({
    ...(await listOrderOps(sqlFrom(req.scope), filter)),
    limit: filter.limit,
    offset: filter.offset,
  })
}
