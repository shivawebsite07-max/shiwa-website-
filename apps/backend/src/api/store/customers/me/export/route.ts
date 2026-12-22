/** GET /store/customers/me/export: everything we hold about the customer, as a JSON file (PRD §20, right of access). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { privacyOf } from "../../../../../privacy/consent"
import { exportData } from "../../../../../privacy/export"
import { notFound } from "../../../../_lib"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const customerId = req.auth_context.actor_id
  const data = await exportData(req.scope, customerId)
  if (!data) throw notFound("The account")
  await privacyOf(req.scope).addEvent("data_exported", "customer", customerId, {})
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Content-Disposition", 'attachment; filename="shiva-jewel-my-data.json"')
  res.status(200).json(data)
}
