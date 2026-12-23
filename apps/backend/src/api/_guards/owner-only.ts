import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/**
 * Admin pages only the owner may use. Medusa has already refused everybody without a staff login.
 * TODO(Task 11.1): refuse the role "staff" here with 403. Until then every staff login counts as the owner.
 */
export function ownerOnly(
  _req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  next()
}
