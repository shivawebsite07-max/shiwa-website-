/** POST /admin/order-ops/:id/confirm { reason }: the customer has confirmed the cash order on the phone (Task 6.8, OP-05). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { confirmCashOrder } from "../../../../../orders/cancel"
import { adminId, note, parse } from "../../../../_lib"
import { changeOrder } from "../../_lib"

const bodySchema = z.strictObject({ reason: note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { reason } = parse(bodySchema, req.body)
  const actor = { type: "user", id: adminId(req) } as const
  await changeOrder(req, res, (orderId) => confirmCashOrder(req.scope, orderId, { actor, reason }))
}
