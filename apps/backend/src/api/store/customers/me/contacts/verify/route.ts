/** POST /store/customers/me/contacts/verify { email | phone, request_id, code }: adds it as a way to log in. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { addContact } from "../../../../../../auth/account"
import { readReceiver } from "../../../../../../auth/receiver"
import { parse } from "../../../../../_lib"
import { acceptCode, codeFields } from "../../../../auth/_lib"

const bodySchema = z.object(codeFields).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { request_id, code, ...input } = parse(bodySchema, req.body)
  const receiver = readReceiver(input)
  const { actor_id: customerId, auth_identity_id } = req.auth_context
  const use = { purpose: "add_contact" as const, receiver, about: customerId }
  if (!(await acceptCode(req, res, use, { request_id, code }))) return
  await addContact(req.scope, customerId, auth_identity_id, receiver)
  res.status(200).json({ ok: true })
}
