/**
 * GET /admin/refund-requests?status=open&order_id=: money that must go back, or has gone back (Tasks 6.6, 7.2; AD-16).
 * POST { key, order_id, type, pieces | amount_paise | undelivered, as_store_credit, note }: staff ask for a refund. It is sent only after somebody has approved
 * it. The same `key` again gives the same refund, so a double tap asks once.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../lib/db"
import { listRefunds, requestByStaff, showRefund } from "../../../refunds/requests"
import { REFUND_STATUSES } from "../../../refunds/rules"
import { isOwner } from "../../_guards/roles"
import { adminId, note, pageOf, parse } from "../../_lib"

const id = z.string().min(1).max(80)
const querySchema = z.strictObject({
  status: z.enum(["open", "all", ...REFUND_STATUSES]).default("open"),
  order_id: id.optional(),
  ...pageOf,
})

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { status, order_id, ...page } = parse(querySchema, req.query)
  const refunds = await listRefunds(sqlFrom(req.scope), { status, order_id }, page)
  res.json({ refund_requests: refunds })
}

const bodySchema = z.strictObject({
  key: z.string().regex(/^[A-Za-z0-9_-]{8,50}$/, "has 8 to 50 letters, digits, - or _"),
  order_id: id,
  type: z.enum(["partial", "goodwill"]),
  undelivered: z.boolean().optional(),
  pieces: z
    .array(z.strictObject({ order_line_id: id, quantity: z.number().int().min(1).max(100) }))
    .min(1)
    .max(100)
    .optional(),
  amount_paise: z.number().int().min(100, "is at least ₹1").max(1_000_000_000).optional(),
  as_store_credit: z.boolean().optional(),
  note,
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const {
    order_id: orderId,
    amount_paise: amountPaise,
    as_store_credit: asCredit,
    ...body
  } = parse(bodySchema, req.body)
  const who = { by: adminId(req) ?? "staff", isOwner: isOwner(req) }
  const { id: made } = await requestByStaff(
    req.scope,
    { ...body, orderId, amountPaise, asCredit },
    who,
  )
  res.json({ refund_request: await showRefund(sqlFrom(req.scope), made) })
}
