/**
 * POST /store/carts/:id/tax-identity { kind: "pan", pan } or { kind: "form97", no_pan: true } (Task 5.4; CO-16): only for
 * orders above ₹2 lakh. guardOwnership has checked the cart. Answers with the masked PAN, never the whole one.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { maskPan, saveTaxIdentity, taxIdentitySchema } from "../../../../../checkout/tax-identity"
import { computeCheckoutTotals } from "../../../../../checkout/totals"
import { sqlFrom } from "../../../../../lib/db"
import { clientIp, notFound, parse } from "../../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const input = parse(taxIdentitySchema, req.body)
  const cartId = String(req.params.id)
  const totals = await computeCheckoutTotals(req.scope, cartId, {
    paymentMethod: "online",
    ip: clientIp(req),
  })
  if (!totals) throw notFound("Cart")
  // Data we don't need is never collected
  if (!totals.decision.panRequired) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order doesn't need a PAN.")
  }
  await saveTaxIdentity(sqlFrom(req.scope), cartId, input)
  res.setHeader("Cache-Control", "no-store")
  res.json({
    tax_identity: { kind: input.kind, masked: input.kind === "pan" ? maskPan(input.pan) : null },
  })
}
