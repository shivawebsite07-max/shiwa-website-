/** POST /store/customers/me/delete-request/code { turnstile_token }: sends the code that confirms the deletion. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { maskReceiver } from "../../../../../../auth/receiver"
import { parse } from "../../../../../_lib"
import { answerCodeRequest, turnstileToken } from "../../../../auth/_lib"
import { deletionCode, deletionOf, refuseOpenOrders } from "../_lib"

const bodySchema = z.object({ turnstile_token: turnstileToken }).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { turnstile_token } = parse(bodySchema, req.body)
  const { receiver, openOrders } = await deletionOf(req)
  if (await refuseOpenOrders(req, res, openOrders)) return
  await answerCodeRequest(req, res, deletionCode(req, receiver), turnstile_token, {
    more: { code_goes_to: maskReceiver(receiver) },
  })
}
