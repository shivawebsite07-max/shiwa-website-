/** POST /store/orders/track/code { order_number, phone, turnstile_token }: sends a code that opens the details. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { maskReceiver } from "../../../../../auth/receiver"
import { parse } from "../../../../_lib"
import { answerCodeRequest, turnstileToken } from "../../../auth/_lib"
import { orderFields, trackedOrder } from "../../_lib"

const bodySchema = z.object({ ...orderFields, turnstile_token: turnstileToken }).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { turnstile_token, ...input } = parse(bodySchema, req.body)
  const { order, receiver } = await trackedOrder(req, input)
  if (!receiver) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "This order has no email address, so we can't send a code. Please contact us for the details.",
    )
  }
  const use = { purpose: "order_details" as const, receiver, about: order.id }
  await answerCodeRequest(req, res, use, turnstile_token, {
    more: { sent_to: maskReceiver(receiver) },
  })
}
