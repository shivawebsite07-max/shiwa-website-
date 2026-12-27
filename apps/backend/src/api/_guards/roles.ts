import type { MedusaRequest } from "@medusajs/framework/http"

/**
 * Whether this login belongs to the owner or a partner. For rules inside a route; whole routes use `ownerOnly`.
 * TODO(Task 11.1): look at the role of the login. Until then every staff login counts as the owner.
 */
export const isOwner = (_req: MedusaRequest): boolean => true
