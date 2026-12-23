/**
 * POST /store/orders/track/verify { order_number, phone, request_id, code }: gives the pass for GET /store/orders/:id,
 * to send in the header x-order-token. The storefront keeps it in an HttpOnly cookie.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { giveOrderAccess } from "../../../../../auth/order-access"
import { parse } from "../../../../_lib"
import { acceptCode, codeFields } from "../../../auth/_lib"
import { orderFields, trackedOrder } from "../../_lib"

const { request_id, code } = codeFields
const bodySchema = z.object({ ...orderFields, request_id, code }).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { order_number, phone, ...typed } = parse(bodySchema, req.body)
  const { order, receiver } = await trackedOrder(req, { order_number, phone })
  if (!receiver) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Please ask for a code.")
  const use = { purpose: "order_details" as const, receiver, about: order.id }
  if (!(await acceptCode(req, res, use, typed))) return
  res.status(200).json({ order_id: order.id, ...(await giveOrderAccess(req.scope, order.id)) })
}
