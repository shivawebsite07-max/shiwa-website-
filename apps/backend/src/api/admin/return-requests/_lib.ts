/** Shared by the staff's routes for one return (Task 7.4). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../../../lib/db"
import { MoveRefused } from "../../../orders/order-ops"
import { readReturn } from "../../../returns/decide"
import { adminId, notFound } from "../../_lib"

/** Does the work and answers with the return as it is now. `work` gives null for an unknown one. */
export async function changeReturn(
  req: MedusaRequest,
  res: MedusaResponse,
  work: (id: string, by: string) => Promise<unknown>,
): Promise<void> {
  const id = String(req.params.id)
  try {
    if ((await work(id, adminId(req) ?? "staff")) === null) throw notFound("Return")
  } catch (error) {
    if (!(error instanceof MoveRefused)) throw error
    res.status(409).json({ type: "not_allowed", message: `${error.message}.` })
    return
  }
  res.json({ return: await readReturn(sqlFrom(req.scope), id) })
}
