/** POST /store/orders/track { order_number, phone }: only the status of the order, nothing personal (TR-01). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { maskReceiver } from "../../../../auth/receiver"
import { parse } from "../../../_lib"
import { orderFields, trackedOrder } from "../_lib"

const bodySchema = z.object(orderFields).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "no-store")
  const { order, receiver } = await trackedOrder(req, parse(bodySchema, req.body))
  res.status(200).json({
    order: { number: order.number, placed_at: order.placed_at, status: order.status },
    code_goes_to: receiver && maskReceiver(receiver),
  })
}
