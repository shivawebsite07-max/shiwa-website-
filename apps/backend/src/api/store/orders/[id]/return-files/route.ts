/**
 * POST /store/orders/:id/return-files { type, size }: a link that takes one photo or video, for 15 minutes (Task 7.4; RX-02). The file goes straight
 * to the private storage. Its id is then sent with the return.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { askForUpload, uploadSchema } from "../../../../../returns/files"
import { returnsOf } from "../../../../../returns/request"
import { notFound, parse } from "../../../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const file = parse(z.strictObject(uploadSchema), req.body)
  const orderId = String(req.params.id)
  const found = await returnsOf(sqlFrom(req.scope), orderId)
  if (!found) throw notFound("Order")
  if (!found.can_return) {
    res.status(409).json({ type: "not_possible", message: found.problem })
    return
  }
  res
    .status(201)
    .json(await askForUpload(req.scope, { orderId, purpose: "return", by: null }, file))
}
