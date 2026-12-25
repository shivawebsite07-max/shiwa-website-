/** POST /store/payment-link { token, cart_id }: opens a "complete your payment" message (Task 6.5, CO-10). `cart_id`: the one the browser has. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { openPayLink } from "../../../checkout/open-pay-link"
import { notFound, parse } from "../../_lib"

const bodySchema = z.strictObject({
  token: z.string().regex(/^[\w-]{40,400}$/),
  cart_id: z.string().max(60).nullable().default(null),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const { token, cart_id: have } = parse(bodySchema, req.body)
  const login = (req as { auth_context?: { actor_type?: string; actor_id?: string } }).auth_context
  const customerId = login?.actor_type === "customer" ? (login.actor_id ?? null) : null
  const opened = await openPayLink(req.scope, { token, have, customerId })
  if (opened === "unknown") throw notFound("Payment link")
  if (opened === "login") {
    res.status(401).json({
      type: "login_needed",
      message: "Please log in to your account first. Then open the link again.",
    })
    return
  }
  res.json({ cart_id: opened.cartId })
}
