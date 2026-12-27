/** POST /admin/return-requests/:id/received: the parcel is in the shop and can be checked (Task 7.4; AD-06) */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { receiveReturn } from "../../../../../returns/decide"
import { parse } from "../../../../_lib"
import { changeReturn } from "../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.strictObject({}), req.body ?? {})
  await changeReturn(req, res, (id, by) => receiveReturn(req.scope, id, by))
}
