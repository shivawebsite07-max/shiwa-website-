/**
 * POST /admin/refund-requests/:id/paid-out { utr }: the owner has sent the money of a cash order (Task 7.3; PRD §11). The account is deleted, the
 * customer is told. Twice with the same number is the same as once.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { recordPayout } from "../../../../../refunds/cash-back"
import { adminId, parse } from "../../../../_lib"
import { changeRefund } from "../../_lib"

const bodySchema = z.strictObject({
  utr: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8,30}$/, "is the bank's number for the transfer: 8 to 30 letters and digits"),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { utr } = parse(bodySchema, req.body)
  const by = adminId(req) ?? "staff"
  await changeRefund(req, res, (id) => recordPayout(req.scope, id, { utr, by }))
}
