/** POST /admin/refund-requests/:id/reject { reason }: no refund, or one that Razorpay can't send is given up (Task 7.2, AD-16). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { rejectRefund } from "../../../../../refunds/requests"
import { adminId, note, parse } from "../../../../_lib"
import { changeRefund } from "../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { reason } = parse(z.strictObject({ reason: note }), req.body)
  const by = adminId(req) ?? "staff"
  await changeRefund(req, res, (id) => rejectRefund(req.scope, id, { by, reason }))
}
