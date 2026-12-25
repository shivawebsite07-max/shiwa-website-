/** GET /admin/cod-calls: customers to call, because nobody has confirmed their cash order (Task 6.8, OP-05). The page comes in Phase 11. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../lib/db"
import { cashOrdersToCall } from "../../../orders/cod-calls"
import { noQuery } from "../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  res.setHeader("Cache-Control", "no-store")
  res.json({ orders: await cashOrdersToCall(sqlFrom(req.scope)) })
}
