/**
 * POST /admin/order-ops/:id/files { purpose: "packing" | "qc", type, size }: a link that takes one photo or video of a parcel, or of the check of a
 * return, for 15 minutes (Task 7.4; AD-19, AD-20).
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { sqlFrom } from "../../../../../lib/db"
import { orderOpsOf } from "../../../../../orders/order-ops"
import { askForUpload, uploadSchema } from "../../../../../returns/files"
import { adminId, notFound, parse } from "../../../../_lib"

const bodySchema = z.strictObject({ purpose: z.enum(["packing", "qc"]), ...uploadSchema })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { purpose, ...file } = parse(bodySchema, req.body)
  const orderId = String(req.params.id)
  if (!(await orderOpsOf(sqlFrom(req.scope), orderId))) throw notFound("Order")
  const about = { orderId, purpose, by: adminId(req) ?? "staff" }
  res.status(201).json(await askForUpload(req.scope, about, file))
}
