/**
 * GET /store/carts/:id/checkout-rules (Task 5.4; CO-07, CO-16, T13): whether this cart can be paid in cash, if not why,
 * and whether a PAN is needed. guardOwnership has checked the cart. Only for showing: the server decides again when the
 * order is placed. That an order will be checked by hand is not said here, so nobody can try out the limits.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { checkCart } from "../../../../../checkout/facts"
import { sqlFrom } from "../../../../../lib/db"
import { clientIp, notFound, parse } from "../../../../_lib"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.object({}).strict(), req.query)
  const checked = await checkCart(sqlFrom(req.scope), String(req.params.id), {
    ip: clientIp(req),
    payment: "online",
  })
  if (!checked) throw notFound("Cart")
  const { decision, tax_identity } = checked
  res.setHeader("Cache-Control", "no-store")
  res.json({
    checkout_rules: {
      cod: {
        allowed: decision.codAllowed,
        reason: decision.codReason?.text ?? null,
        reason_code: decision.codReason?.code ?? null,
      },
      tax_identity: {
        required: decision.panRequired,
        given: tax_identity && { kind: tax_identity.kind, masked: tax_identity.masked },
      },
    },
  })
}
