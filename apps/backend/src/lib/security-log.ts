/** Notes attempts to open somebody else's data, and warns the owner when one visitor makes many (PRD §12, T34). */
import type { MedusaRequest } from "@medusajs/framework/http"
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { networkOf } from "../auth/codes"
import { keyedHash } from "../auth/keyed-hash"
import { alertOwner } from "./owner-alerts"
import { RateLimiter } from "./rate-limit"

export const ATTEMPTS_PER_HOUR = 20
const attempts = new RateLimiter(ATTEMPTS_PER_HOUR - 1, 50_000, 60 * 60_000)

export type Blocked = {
  /** The route with its parameter names, never the ids that were sent */
  route: string
  kind: string
  answer: "foreign" | "unknown"
  customerId: string | null
  ip: string
  suspicious: boolean
}

export function reportBlocked(req: MedusaRequest, { ip, suspicious, ...blocked }: Blocked): void {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  // Tells apart visitors without keeping their address
  const visitor = keyedHash("security-log", networkOf(ip)).slice(0, 12)
  const request = (req as { requestId?: string }).requestId?.slice(0, 64)
  logger.warn(`Security: not_yours ${JSON.stringify({ ...blocked, visitor, request })}`)
  if (suspicious && attempts.hit(visitor) > 0) {
    void alertOwner(logger, {
      severity: "warning",
      key: `not-yours:${visitor}`,
      title: "One visitor tries many orders or addresses that aren't theirs",
      details: `All were refused. At least ${ATTEMPTS_PER_HOUR} attempts within an hour, last on "${blocked.route}". Search the log for visitor ${visitor}.`,
    })
  }
}
