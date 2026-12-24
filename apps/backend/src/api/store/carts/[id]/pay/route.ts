/**
 * POST /store/carts/:id/pay { method: "online" }, header x-total-version (Task 6.4; CO-06, CO-10, CT-05, T07, T33). Sets the pieces aside
 * and answers with what Razorpay's window needs. Tapping again gives the same answer. guardOwnership has checked the cart.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { Refusal } from "../../../../../checkout/refusal"
import { startPayment } from "../../../../../checkout/start-payment"
import { clientIp, notFound, parse } from "../../../../_lib"
import { TOTAL_VERSION_HEADER } from "../../../../_middlewares"

// TODO(Task 6.8): cash on delivery. startPayment knows it, but nothing makes the order yet
const bodySchema = z.object({ method: z.literal("online") }).strict()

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
      },
    })
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    res.status(error.status).json(error.body)
  }
}
