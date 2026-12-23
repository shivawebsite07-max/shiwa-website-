/**
 * GET /store/carts/:id/checkout-rules (Task 5.4; CO-07, CO-16, T13): whether this cart can be paid in cash, if not why,
 * and whether a PAN is needed. guardOwnership has checked the cart. Only for showing: the server decides again when the
 * order is placed. That an order will be checked by hand is not said here, so nobody can try out the limits.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { computeCheckoutTotals, showRules } from "../../../../../checkout/totals"
import { clientIp, notFound, parse } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const totals = await computeCheckoutTotals(req.scope, String(req.params.id), {
    paymentMethod: "online",
    ip: clientIp(req),
  })
  if (!totals) throw notFound("Cart")
  res.setHeader("Cache-Control", "no-store")
  res.json({ checkout_rules: showRules(totals) })
}
