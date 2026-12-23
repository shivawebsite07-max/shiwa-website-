/**
 * POST /store/customers/me/contacts/code { turnstile_token }: the first step to add or replace an email or phone. Sends
 * a code to the present one, so an open login alone is not enough to take over the account.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { maskReceiver } from "../../../../../../auth/receiver"
import { parse } from "../../../../../_lib"
import { answerCodeRequest, turnstileToken } from "../../../../auth/_lib"
import { whoAmI } from "../../_lib"
import { changeCode } from "../_lib"

const bodySchema = z.object({ turnstile_token: turnstileToken }).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { turnstile_token } = parse(bodySchema, req.body)
  const { person, receiver } = await whoAmI(req)
  await answerCodeRequest(req, res, changeCode(person.id, receiver), turnstile_token, {
    more: { code_goes_to: maskReceiver(receiver) },
  })
}
