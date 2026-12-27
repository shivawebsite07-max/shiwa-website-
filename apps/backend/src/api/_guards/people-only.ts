import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/**
 * Medusa also lets a program in, with a secret API key that every login can make. Such a key counts as somebody else, so one person could ask for a
 * refund and approve it with their own key (AD-16). The shop needs no such keys, so they open nothing (Phase 7 review, ADR 0039).
 */
export function peopleOnly(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  const login = (req as { auth_context?: { actor_type?: string } }).auth_context
  if (login && login.actor_type !== "user") {
    res.status(403).json({
      type: "not_allowed",
      message: "Secret API keys can't be used in this shop. Please log in with your own account.",
    })
    return
  }
  next()
}
