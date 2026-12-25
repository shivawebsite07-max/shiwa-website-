/**
 * GET /store/dev/checkouts/:id: the shop's records about one test cart, for the test page (Task 6.9; docs/adr/0031). Doesn't exist in
 * production or without DEV_HARNESS=true. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { checkoutRecords, testPageOpen } from "../../../../../checkout/test-page"
import { sqlFrom } from "../../../../../lib/db"
import { noQuery, notFound } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  if (!testPageOpen(process.env)) throw notFound("Cart")
  noQuery(req)
  res.json({ records: await checkoutRecords(sqlFrom(req.scope), String(req.params.id)) })
}
