/** GET /admin/order-ops/:id: one order with its history, payments, ledger and invoice number (Task 6.5). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../../lib/db"
import { readOrderOps } from "../../../../orders/for-staff"
import { noQuery, notFound } from "../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  const order = await readOrderOps(sqlFrom(req.scope), String(req.params.id))
  if (!order) throw notFound("Order")
  res.json({ order })
}
