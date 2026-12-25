/**
 * POST /admin/order-ops/:id/cancel { by, reason }: cancels an order that isn't packed yet (Task 6.8, OP-04, OP-05, T14). `by` says who wanted it:
 * the customer reads that in the message. What was paid online is asked back by itself.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { cancelOrder } from "../../../../../orders/cancel"
import { adminId, note, parse } from "../../../../_lib"
import { changeOrder } from "../../_lib"

const bodySchema = z.strictObject({ by: z.enum(["customer", "shop"]), reason: note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { by, reason } = parse(bodySchema, req.body)
  await changeOrder(req, res, (orderId) =>
    cancelOrder(req.scope, orderId, {
      actor: { type: "user", id: adminId(req) },
      code: by === "customer" ? "by_customer" : "by_shop",
      note: reason,
    }),
  )
}
