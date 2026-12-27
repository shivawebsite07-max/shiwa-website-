/**
 * POST /admin/refund-requests/:id/done { gateway_refund_id }: somebody has sent this refund in Razorpay's dashboard (Tasks 6.6, 7.2). Razorpay is
 * asked whether this payment has a refund with this id and amount. Normally the shop sends refunds itself.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { RazorpayError, razorpayFrom } from "../../../../../lib/razorpay"
import { sqlFrom } from "../../../../../lib/db"
import { showRefund } from "../../../../../refunds/requests"
import { markSentByHand } from "../../../../../refunds/send"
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
    const row = await markSentByHand(req.scope, client, String(req.params.id), {
      by: adminId(req) ?? "staff",
      refundId,
    })
    if (!row) throw notFound("Refund request")
    res.json({ refund_request: await showRefund(sqlFrom(req.scope), row.id) })
  } catch (error) {
    if (!(error instanceof RazorpayError)) throw error
    unreachable()
  }
}
