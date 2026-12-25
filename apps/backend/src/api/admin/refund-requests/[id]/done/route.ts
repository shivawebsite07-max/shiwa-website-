/**
 * POST /admin/refund-requests/:id/done { gateway_refund_id }: the owner has sent the money back in Razorpay's dashboard (Task 6.6). Razorpay
 * is asked whether it is true. TODO(Task 7.2): the shop sends refunds itself.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { RazorpayError, razorpayFrom } from "../../../../../lib/razorpay"
import { markRefundDone } from "../../../../../orders/open-points"
import { adminId, notFound, parse } from "../../../../_lib"

const bodySchema = z.strictObject({
  gateway_refund_id: z
    .string()
    .regex(/^rfnd_[A-Za-z0-9]{6,40}$/, "is the id that starts with rfnd_"),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { gateway_refund_id: refundId } = parse(bodySchema, req.body)
  const unreachable = () =>
    res.status(503).json({
      type: "try_again",
      message: "Razorpay can't be asked just now. Please try again in a few minutes.",
    })
  const client = razorpayFrom(process.env)
  if (!client) return void unreachable()
  try {
    const row = await markRefundDone(sqlFrom(req.scope), client, String(req.params.id), {
      by: adminId(req) ?? "staff",
      refundId,
    })
    if (!row) throw notFound("Refund request")
    res.json({ refund_request: row })
  } catch (error) {
    if (!(error instanceof RazorpayError)) throw error
    unreachable()
  }
}
