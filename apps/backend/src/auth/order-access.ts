/**
 * The pass that opens one order for somebody who isn't logged in (Task 4.3, TR-01): right after a guest has bought,
 * or after a tracking code. It holds the order, an end time and a signature, so it can't be changed or guessed.
 */
import { timingSafeEqual } from "node:crypto"

import { keyedHash } from "./keyed-hash"

/** Decided by the owner (docs/decisions.md Part 0, item 8) */
export const ORDER_ACCESS_MINUTES = 30

const sign = (orderId: string, until: string) => keyedHash("order-access", orderId, until)

export function orderAccess(orderId: string, now = Date.now()) {
  const until = Math.floor(now / 1000) + ORDER_ACCESS_MINUTES * 60
  return {
    token: `${orderId}.${until}.${sign(orderId, String(until))}`,
    expires_at: new Date(until * 1000).toISOString(),
  }
}

export function opensOrder(token: string | undefined, orderId: string, now = Date.now()): boolean {
  const match = /^(\w{1,64})\.(\d{10})\.([0-9a-f]{64})$/.exec(token ?? "")
  if (!match) return false
  const [, order, until, signature] = match as unknown as [string, string, string, string]
  const right = timingSafeEqual(
    Buffer.from(signature, "hex"),
    Buffer.from(sign(order, until), "hex"),
  )
  return right && order === orderId && Number(until) * 1000 > now
}
