/** Notes attempts to open somebody else's data or to set a price, and warns the owner of many (PRD §12, T33, T34). */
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

type Attempt = {
  event: string
  /** The route with its parameter names, never the ids that were sent */
  route: string
  details: object
  ip: string
  /** Warns the owner when there are many of them */
  suspicious: boolean
  title: string
}

function report(
  req: MedusaRequest,
  { event, route, details, ip, suspicious, title }: Attempt,
): void {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  // Tells apart visitors without keeping their address
  const visitor = keyedHash("security-log", networkOf(ip)).slice(0, 12)
  const request = (req as { requestId?: string }).requestId?.slice(0, 64)
  logger.warn(`Security: ${event} ${JSON.stringify({ route, ...details, visitor, request })}`)
  if (suspicious && attempts.hit(visitor) > 0) {
    void alertOwner(logger, {
      severity: "warning",
      key: `${event}:${visitor}`,
      title,
      details: `All were refused. At least ${ATTEMPTS_PER_HOUR} attempts within an hour, last on "${route}". Search the log for visitor ${visitor}.`,
    })
  }
}

export function reportBlocked(
  req: MedusaRequest,
  { ip, suspicious, route, ...details }: Blocked,
): void {
  const title = "One visitor tries many orders or addresses that aren't theirs"
  report(req, { event: "not_yours", route, details, ip, suspicious, title })
}

/** The browser sent a price or total of its own (T33). Only the names of the fields are kept. */
export function reportTampering(
  req: MedusaRequest,
  { ip, route, fields }: { ip: string; route: string; fields: string[] },
): void {
  const title = "One visitor tries to set prices of their own"
  const details = { fields: fields.slice(0, 5) }
  report(req, { event: "own_price", route, details, ip, suspicious: true, title })
}
