/** POST /admin/refund-requests/:id/approve: the refund may be sent (Task 7.2, AD-16). Twice is the same as once. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { approveRefund } from "../../../../../refunds/requests"
import { isOwner } from "../../../../_guards/roles"
import { adminId, parse } from "../../../../_lib"
import { changeRefund } from "../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.strictObject({}), req.body ?? {})
  const who = { by: adminId(req) ?? "staff", isOwner: isOwner(req) }
  await changeRefund(req, res, (id) => approveRefund(req.scope, id, who))
}
