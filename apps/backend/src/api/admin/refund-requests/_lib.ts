/** Shared by the staff's routes for refunds (Task 7.2). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../lib/db"
import { showRefund } from "../../../refunds/requests"
import { notFound } from "../../_lib"

/** Does the work and answers with the refund as it is now. `null` from the work: there is no such refund. */
export async function changeRefund(
  req: MedusaRequest,
  res: MedusaResponse,
  work: (id: string) => Promise<unknown>,
): Promise<void> {
  const id = String(req.params.id)
  if ((await work(id)) === null) throw notFound("Refund")
  res.json({ refund_request: await showRefund(sqlFrom(req.scope), id) })
}
