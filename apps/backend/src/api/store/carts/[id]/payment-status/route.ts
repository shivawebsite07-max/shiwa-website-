/** GET /store/carts/:id/payment-status: for the page that waits for the bank (Task 6.5). guardOwnership has checked the cart. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { paymentStatus } from "../../../../../checkout/payment-status"
import { sqlFrom } from "../../../../../lib/db"
import { noQuery } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  noQuery(req)
  res.setHeader("Cache-Control", "no-store")
  res.json({ payment: await paymentStatus(sqlFrom(req.scope), String(req.params.id)) })
}
