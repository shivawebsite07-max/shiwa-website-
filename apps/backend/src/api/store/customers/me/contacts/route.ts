/**
 * POST /store/customers/me/contacts { email | phone, request_id, code, turnstile_token }: the second step. Checks the
 * code that went to the present email or phone, then sends another one to the new email or phone.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { readReceiver } from "../../../../../auth/receiver"
import { parse } from "../../../../_lib"
import { acceptCode, answerCodeRequest, codeFields, turnstileToken } from "../../../auth/_lib"
import { whoAmI } from "../_lib"
import { changeCode } from "./_lib"

const bodySchema = z.object({ ...codeFields, turnstile_token: turnstileToken }).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { turnstile_token, request_id, code, ...input } = parse(bodySchema, req.body)
  const added = readReceiver(input)
  const { person, receiver } = await whoAmI(req)
  const use = { purpose: "add_contact" as const, receiver: added, about: person.id }
  await answerCodeRequest(req, res, use, turnstile_token, {
    onlyIf: () => acceptCode(req, res, changeCode(person.id, receiver), { request_id, code }),
  })
}
