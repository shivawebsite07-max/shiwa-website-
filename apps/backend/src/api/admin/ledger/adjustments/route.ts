/**
 * POST /admin/ledger/adjustments { key, direction, amount_paise, reason }: a correction by the owner (Task 7.1). `key` is new for each one, so a
 * double tap writes one row. It moves no money: it only says what happened outside the shop's own systems.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { adjust } from "../../../../ledger/by-hand"
import { adminId, note, parse } from "../../../_lib"

const id = z.string().min(1).max(80).optional()
const bodySchema = z.strictObject({
  key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "has 8 to 64 letters, digits, - or _"),
  direction: z.enum(["+", "-"]),
  amount_paise: z.number().int().min(1).max(1_000_000_000),
  reason: note,
  order_id: id,
  payment_id: id,
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = parse(bodySchema, req.body)
  const added = await adjust(
    req.scope,
    {
      key: body.key,
      direction: body.direction,
      amountPaise: body.amount_paise,
      reason: body.reason,
      orderId: body.order_id,
      paymentId: body.payment_id,
    },
    adminId(req) ?? "staff",
  )
  res.json({ added })
}
