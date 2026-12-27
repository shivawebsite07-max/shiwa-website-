/** POST /admin/return-requests/:id/refuse { reason }: also after it was approved, when the parcel never came. The customer reads the reason (Task 7.4; RX-04, AD-06) */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { refuseReturn } from "../../../../../returns/decide"
import { note, parse } from "../../../../_lib"
import { changeReturn } from "../../_lib"

const bodySchema = z.strictObject({ reason: note })

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { reason } = parse(bodySchema, req.body)
  await changeReturn(req, res, (id, by) => refuseReturn(req.scope, id, { by, reason }))
}
