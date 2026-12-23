/** Shared by the "Track order" routes (Task 4.3, TR-01). */
import type { MedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { parseIndianMobile } from "../../../lib/phone"
import { reportBlocked } from "../../../lib/security-log"
import {
  findForTracking,
  parseOrderNumber,
  trackingReceiver,
  type TrackedOrder,
} from "../../../orders/find-for-tracking"
import { clientIp } from "../../_lib"
import { loginMethods } from "../auth/_lib"

export const orderFields = {
  order_number: z.string().max(20),
  phone: z.string().max(25),
}

/** The order, and who gets the code for its details (null: nobody can). Anything that doesn't fit answers 404. */
export async function trackedOrder(
  req: MedusaRequest,
  input: { order_number: string; phone: string },
): Promise<{ order: TrackedOrder; receiver: ReturnType<typeof trackingReceiver> }> {
  const number = parseOrderNumber(input.order_number)
  const phone = parseIndianMobile(input.phone)
  if (!number || !phone) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      number
        ? "Enter a 10-digit Indian mobile number that starts with 6, 7, 8 or 9."
        : "Enter the order number from your order message, for example SJ10482.",
    )
  }
  const order = await findForTracking(req.scope, number, phone)
  if (!order) {
    reportBlocked(req, {
      route: "POST /store/orders/track",
      kind: "order_number",
      answer: "unknown",
      customerId: null,
      ip: clientIp(req),
      suspicious: true,
    })
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "We couldn't find an order with this number and mobile number. Please check both.",
    )
  }
  const { whatsapp } = await loginMethods(req.scope)
  return { order, receiver: trackingReceiver(order, whatsapp) }
}
