/** POST /admin/return-requests/:id/approve: the customer may send it, and the pickup is booked (Task 7.4; RX-04, AD-06) */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { approveReturn } from "../../../../../returns/decide"
import { parse } from "../../../../_lib"
import { changeReturn } from "../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.strictObject({}), req.body ?? {})
  await changeReturn(req, res, (id, by) => approveReturn(req.scope, id, by))
}
