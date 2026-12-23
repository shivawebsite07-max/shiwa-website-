/** Shared by the routes that need a code to the customer's present email or phone. */
import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"

import type { Receiver } from "../../../../auth/receiver"
import { personOf, receiverFor, type Person } from "../../../../privacy/person"
import { notFound } from "../../../_lib"
import { loginMethods } from "../../auth/_lib"

export async function whoAmI(
  req: AuthenticatedMedusaRequest,
): Promise<{ person: Person; receiver: Receiver }> {
  const person = await personOf(req.scope, req.auth_context.actor_id)
  const receiver = person && receiverFor(person, await loginMethods(req.scope))
  if (!person || !receiver) throw notFound("The account")
  return { person, receiver }
}
