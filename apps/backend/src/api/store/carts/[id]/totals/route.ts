/**
 * GET /store/carts/:id/totals?payment=online|cod&shipping_option_id=…&seen=<version> (Task 5.6; CO-08, CO-15, CT-04,
 * CT-05): everything this cart costs, in paise, and what stands in the way of paying. `changed` = the page must show the
 * new total and the warnings before the customer can pay. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { computeCheckoutTotals, showTotals } from "../../../../../checkout/totals"
import { clientIp, notFound, parse } from "../../../../_lib"

const querySchema = z
  .object({
    payment: z.enum(["online", "cod"]).optional(),
    shipping_option_id: z.string().max(100).optional(),
    seen: z.string().max(64).optional(),
  })
  .strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { payment, shipping_option_id, seen } = parse(querySchema, req.query)
  const totals = await computeCheckoutTotals(req.scope, String(req.params.id), {
    paymentMethod: payment ?? null,
    shippingOptionId: shipping_option_id,
    ip: clientIp(req),
  })
  if (!totals) throw notFound("Cart")
  res.setHeader("Cache-Control", "no-store")
  res.json({ totals: showTotals(totals, seen) })
}
