/** GET /store/orders/summaries: number, status and total of the customer's own orders, newest first (Task 6.5). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../../lib/db"
import { summariesOf } from "../../../../orders/summary"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  res.json({ summaries: await summariesOf(sqlFrom(req.scope), req.auth_context.actor_id) })
}
