/** Shared by the steps of "Delete my account and data" (AC-05). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import type { CodeUse } from "../../../../../auth/codes"
import type { Receiver } from "../../../../../auth/receiver"
import { privacyOf } from "../../../../../privacy/consent"
import { blocking, ordersOf } from "../../../../../privacy/person"
import { whoAmI } from "../_lib"

export async function deletionOf(req: AuthenticatedMedusaRequest) {
  const { person, receiver } = await whoAmI(req)
  return { receiver, openOrders: blocking(await ordersOf(req.scope, person)) }
}

export const deletionCode = (req: AuthenticatedMedusaRequest, receiver: Receiver): CodeUse => ({
  purpose: "delete_account",
  receiver,
  about: req.auth_context.actor_id,
})

/** True when an open order stops the deletion. Then the answer has been sent. */
export async function refuseOpenOrders(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  orders: string[],
): Promise<boolean> {
  if (orders.length === 0) return false
  await privacyOf(req.scope).addEvent("deletion_refused", "customer", req.auth_context.actor_id, {
    open_orders: orders.length,
  })
  res.status(409).json({ type: "open_orders", message: whyNot(orders), open_orders: orders })
  return true
}

export function whyNot(orders: string[]): string {
  const one = orders.length === 1
  return `Your ${one ? "order" : "orders"} ${orders.join(", ")} ${one ? "is" : "are"} still open. We need your name and address until ${one ? "it is" : "they are"} delivered, returned or cancelled. After that you can delete your account.`
}
