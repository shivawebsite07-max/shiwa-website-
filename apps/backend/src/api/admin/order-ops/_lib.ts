/** Shared by the staff's routes for one order (Task 6.5). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { LockBusy } from "../../../checkout/stock"
import { sqlFrom } from "../../../lib/db"
import { readOrderOps } from "../../../orders/for-staff"
import { MoveRefused, orderOpsOf } from "../../../orders/order-ops"
import { notFound } from "../../_lib"

/** Does the work and answers with the order as it is now. A step that isn't allowed answers 409. */
export async function changeOrder(
  req: MedusaRequest,
  res: MedusaResponse,
  work: (orderId: string) => Promise<unknown>,
): Promise<void> {
  const orderId = String(req.params.id)
  const sql = sqlFrom(req.scope)
  if (!(await orderOpsOf(sql, orderId))) throw notFound("Order")
  try {
    await work(orderId)
  } catch (error) {
    if (error instanceof LockBusy) {
      res.status(409).json({ type: "busy", message: "Please try again in a moment." })
      return
    }
    if (!(error instanceof MoveRefused)) throw error
    res.status(409).json({ type: "not_allowed", message: `${error.message}.` })
    return
  }
  res.json({ order: await readOrderOps(sql, orderId) })
}
