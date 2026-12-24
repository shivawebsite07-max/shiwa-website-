/**
 * POST /store/orders/:id/cancel { reason }: the customer cancels before the order is packed (Task 6.8; OP-04, T20). The reason is optional and
 * is a choice from a list, so nobody has to explain anything. guardOwnership has checked the order.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { LockBusy } from "../../../../../checkout/stock"
import { sqlFrom } from "../../../../../lib/db"
import { cancelOrder } from "../../../../../orders/cancel"
import { MoveRefused } from "../../../../../orders/order-ops"
import { orderSummary } from "../../../../../orders/summary"
import { notFound, parse } from "../../../../_lib"

const bodySchema = z.strictObject({
  reason: z.enum(["changed_mind", "wrong_order", "too_slow", "other"]).nullable().default(null),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const { reason } = parse(bodySchema, req.body ?? {})
  const orderId = String(req.params.id)
  try {
    await cancelOrder(req.scope, orderId, {
      actor: { type: "customer" },
      code: "by_customer",
      note: reason,
    })
  } catch (error) {
    if (error instanceof MoveRefused) {
      res.status(409).json({
        type: "too_late",
        message:
          "Your order is packed already, so it can't be cancelled any more. Please contact us and we will help you.",
      })
      return
    }
    if (!(error instanceof LockBusy)) throw error
    res.status(409).json({ type: "busy", message: "Please try again in a moment." })
    return
  }
  const summary = await orderSummary(sqlFrom(req.scope), orderId)
  if (!summary) throw notFound("Order")
  res.json({ summary })
}
