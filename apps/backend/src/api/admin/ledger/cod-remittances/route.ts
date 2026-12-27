/**
 * POST /admin/ledger/cod-remittances { utr, received_at, orders: [{ order_id, amount_paise }] }: a courier has paid out cash (Task 7.1). All
 * orders of the list are written, or none; the same list again changes nothing.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { recordRemittance } from "../../../../ledger/by-hand"
import { adminId, parse } from "../../../_lib"

const bodySchema = z.strictObject({
  utr: z.string().regex(/^[A-Za-z0-9]{6,40}$/, "is the bank's number: 6 to 40 letters and digits"),
  received_at: z.iso
    .datetime({ offset: true })
    .transform((text) => new Date(text))
    .refine((date) => date.getTime() <= Date.now(), "can't be in the future"),
  orders: z
    .array(
      z.strictObject({
        order_id: z.string().min(1).max(80),
        amount_paise: z.number().int().min(1).max(1_000_000_000),
      }),
    )
    .min(1)
    .max(200)
    .refine(
      (orders) => new Set(orders.map(({ order_id }) => order_id)).size === orders.length,
      "has an order twice",
    ),
})

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { utr, received_at, orders } = parse(bodySchema, req.body)
  const list = orders.map(({ order_id, amount_paise }) => ({
    orderId: order_id,
    amountPaise: amount_paise,
  }))
  const added = await recordRemittance(
    req.scope,
    { utr: utr.toUpperCase(), receivedAt: received_at, orders: list },
    adminId(req) ?? "staff",
  )
  res.json({ added })
}
