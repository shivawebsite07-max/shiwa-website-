import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sqlFrom } from "../lib/db"

/**
 * Medusa lets anybody register an email address and password for staff. That gives no access, but whoever is invited later
 * with that address can't accept (audit of 25 Dec 2026, finding 7). So only an address with an open invitation may register.
 * Medusa's page for invitations doesn't send its token here, and says "server error" when the address is another one.
 */
export async function invitedStaffOnly(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const { email } = (req.body ?? {}) as { email?: unknown }
  const [invitation] =
    typeof email === "string" && email.length <= 254
      ? await sqlFrom(req.scope)(
          `select id from invite where lower(email) = lower(?) and not accepted and expires_at > now()
             and deleted_at is null`,
          [email],
        )
      : []
  if (invitation) return next()
  res.status(401).json({ type: "unauthorized", message: "Only invited staff can register." })
}
