/** POST /store/auth/logout { everywhere }: ends this login, or the logins on all devices (AC-01). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { loginsOf } from "../../../../auth/codes"
import { sessionOf } from "../../../../auth/session"
import { parse } from "../../../_lib"

const bodySchema = z.object({ everywhere: z.boolean().default(false) }).strict()

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const { everywhere } = parse(bodySchema, req.body ?? {})
  await loginsOf(req.scope).endSessions(
    req.auth_context.actor_id,
    everywhere ? null : sessionOf(req),
  )
  res.status(200).json({ ok: true })
}
