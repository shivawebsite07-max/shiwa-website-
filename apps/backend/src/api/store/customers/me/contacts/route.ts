/** POST /store/customers/me/contacts { email | phone, turnstile_token }: sends a code to a new email or phone. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { readReceiver } from "../../../../../auth/receiver"
import { parse } from "../../../../_lib"
import { answerCodeRequest, receiverFields, turnstileToken } from "../../../auth/_lib"

const bodySchema = z.object({ ...receiverFields, turnstile_token: turnstileToken }).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { turnstile_token, ...input } = parse(bodySchema, req.body)
  const use = {
    purpose: "add_contact" as const,
    receiver: readReceiver(input),
    customerId: req.auth_context.actor_id,
  }
  await answerCodeRequest(req, res, use, turnstile_token)
}
