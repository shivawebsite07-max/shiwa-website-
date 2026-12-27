/** GET /admin/refund-requests/:id/account: where the money of a cash order goes, in full. For the owner; every look is noted (Task 7.3). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { showAccount } from "../../../../../refunds/cash-back"
import { adminId, noQuery, notFound } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  res.setHeader("Cache-Control", "no-store")
  const account = await showAccount(req.scope, String(req.params.id), adminId(req) ?? "staff")
  if (!account) throw notFound("Account")
  res.json({ account })
}
