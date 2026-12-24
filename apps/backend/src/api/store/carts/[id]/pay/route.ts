/**
 * POST /store/carts/:id/pay { method }, header x-total-version (Tasks 6.4 and 6.8; CO-06, CO-07, CO-10, CT-05, T07, T33). Sets the pieces
 * aside. "online" answers with what Razorpay's window needs, "cod" with the order. Tapping again gives the same answer. guardOwnership has
 * checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { Refusal } from "../../../../../checkout/refusal"
import { startPayment } from "../../../../../checkout/start-payment"
import { clientIp, notFound, parse } from "../../../../_lib"
import { TOTAL_VERSION_HEADER } from "../../../../_middlewares"

const bodySchema = z.strictObject({ method: z.enum(["online", "cod"]) })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const { method } = parse(bodySchema, req.body)
  try {
    const started = await startPayment(req.scope, String(req.params.id), {
      method,
      seen: String(req.headers[TOTAL_VERSION_HEADER] ?? ""),
      ip: clientIp(req),
    })
    if (!started) throw notFound("Cart")
    res.json({
      payment: {
        method,
        held_until: started.hold.expiresAt,
        razorpay: started.razorpay,
        order: started.order,
      },
    })
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    res.status(error.status).json(error.body)
  }
}
