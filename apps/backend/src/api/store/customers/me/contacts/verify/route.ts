/**
 * POST /store/customers/me/contacts/verify { email | phone, request_id, code }: the last step. Makes it a way to log in,
 * tells the earlier email or phone, and logs out every other device.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { addContact } from "../../../../../../auth/account"
import { loginsOf } from "../../../../../../auth/codes"
import { readReceiver } from "../../../../../../auth/receiver"
import { sessionOf } from "../../../../../../auth/session"
import { queueMessage } from "../../../../../../messaging/queue"
import { parse } from "../../../../../_lib"
import { acceptCode, codeFields } from "../../../../auth/_lib"
import { whoAmI } from "../../_lib"

const bodySchema = z.object(codeFields).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { request_id, code, ...input } = parse(bodySchema, req.body)
  const added = readReceiver(input)
  const { person, receiver: earlier } = await whoAmI(req)
  const use = { purpose: "add_contact" as const, receiver: added, about: person.id }
  if (!(await acceptCode(req, res, use, { request_id, code }))) return
  await addContact(req.scope, person.id, req.auth_context.auth_identity_id, added)
  await loginsOf(req.scope).endOtherSessions(person.id, sessionOf(req))
  await queueMessage(req.scope, {
    event: "auth.contact_changed",
    ...earlier,
    template: "contact_changed",
    params: { what: added.channel === "email" ? "email address" : "mobile number" },
    idempotencyKey: `contact-changed:${request_id}`,
  })
  res.status(200).json({ ok: true })
}
