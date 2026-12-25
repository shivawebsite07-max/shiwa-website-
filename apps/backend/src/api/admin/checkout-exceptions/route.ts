/** GET /admin/checkout-exceptions?state=open: double, late and odd payments that a person must look at (Task 6.6). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { listExceptions } from "../../../orders/open-points"
import { pageOf, parse } from "../../_lib"

const querySchema = z.strictObject({
  state: z.enum(["open", "resolved", "all"]).default("open"),
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { state, ...page } = parse(querySchema, req.query)
  res.json({ checkout_exceptions: await listExceptions(sqlFrom(req.scope), state, page) })
}
