/** POST /store/auth/otp/request { email | phone, turnstile_token }: sends a login code (AC-01, CO-02, T21, T37). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { readReceiver } from "../../../../../auth/receiver"
import { parse } from "../../../../_lib"
import { answerCodeRequest, receiverFields, turnstileToken } from "../../_lib"

const bodySchema = z.object({ ...receiverFields, turnstile_token: turnstileToken }).strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { turnstile_token, ...input } = parse(bodySchema, req.body)
  const use = { purpose: "login" as const, receiver: readReceiver(input) }
  await answerCodeRequest(req, res, use, turnstile_token)
}
