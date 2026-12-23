/**
 * POST /store/carts/:id/tax-identity { kind: "pan", pan } or { kind: "form97", no_pan: true } (Task 5.4; CO-16): only for
 * orders above ₹2 lakh. guardOwnership has checked the cart. Answers with the masked PAN, never the whole one.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { checkCart } from "../../../../../checkout/facts"
import { maskPan, saveTaxIdentity, taxIdentitySchema } from "../../../../../checkout/tax-identity"
import { sqlFrom } from "../../../../../lib/db"
import { clientIp, notFound, parse } from "../../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const input = parse(taxIdentitySchema, req.body)
  const sql = sqlFrom(req.scope)
  const cartId = String(req.params.id)
  const checked = await checkCart(sql, cartId, { ip: clientIp(req), payment: "online" })
  if (!checked) throw notFound("Cart")
  // Data we don't need is never collected
  if (!checked.decision.panRequired) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This order doesn't need a PAN.")
  }
  await saveTaxIdentity(sql, cartId, input)
  res.setHeader("Cache-Control", "no-store")
  res.json({
    tax_identity: { kind: input.kind, masked: input.kind === "pan" ? maskPan(input.pan) : null },
  })
}
