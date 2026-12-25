/** GET /store/orders/:id/summary: status and amounts of one order as it was paid (Task 6.5). guardOwnership has checked the order. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../../../lib/db"
import { orderSummary } from "../../../../../orders/summary"
import { noQuery, notFound } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  res.setHeader("Cache-Control", "no-store")
  const summary = await orderSummary(sqlFrom(req.scope), String(req.params.id))
  if (!summary) throw notFound("Order")
  res.json({ summary })
}
