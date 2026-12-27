/** POST /admin/refund-requests/:id/retry: a failed refund once more, with the same key, so it can't go out twice (Task 7.2, runbook 5). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { retryRefund } from "../../../../../refunds/requests"
import { parse } from "../../../../_lib"
import { changeRefund } from "../../_lib"

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  parse(z.strictObject({}), req.body ?? {})
  await changeRefund(req, res, (id) => retryRefund(req.scope, id))
}
