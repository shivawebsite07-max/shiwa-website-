/**
 * GET /store/dev/checkouts/:id: the shop's records about one test cart, for the test page (Task 6.9; docs/adr/0031). Doesn't exist in
 * production or without DEV_HARNESS=true. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { checkoutRecords, testPageOpen } from "../../../../../checkout/test-page"
import { sqlFrom } from "../../../../../lib/db"
import { notFound, parse } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  if (!testPageOpen(process.env)) throw notFound("Cart")
  parse(z.strictObject({}), req.query)
  res.json({ records: await checkoutRecords(sqlFrom(req.scope), String(req.params.id)) })
}
