/** Small helpers shared by our API routes. */
import { createHash, randomBytes } from "node:crypto"
import type { MedusaRequest, MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { describeIssues } from "../modules/jewellery/validation"

/** Checks input against a (strict) schema; a wrong or unknown field answers 400 (CLAUDE.md rule 8). */
export function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, describeIssues(result.error))
  }
  return result.data
}

/** For a route without filters: rule 8, unknown fields are refused */
export const noQuery = (req: MedusaRequest): void => void parse(z.strictObject({}), req.query)

export const notFound = (what: string): MedusaError =>
  new MedusaError(MedusaError.Types.NOT_FOUND, `${what} was not found`)

/** Sales channels of the publishable key; Medusa has already refused requests without a valid key. */
export const salesChannels = (req: MedusaRequest): string[] =>
  (req as MedusaStoreRequest).publishable_key_context?.sales_channel_ids ?? []

export const adminId = (req: MedusaRequest): string | null =>
  (req as MedusaRequest & { auth_context?: { actor_id?: string } }).auth_context?.actor_id ?? null

/** The logged-in customer, or null for a guest */
export const customerId = (req: MedusaRequest): string | null => {
  const login = (req as { auth_context?: { actor_type?: string; actor_id?: string } }).auth_context
  return login?.actor_type === "customer" ? (login.actor_id ?? null) : null
}

/**
 * Lets Cloudflare and browsers keep an answer for a minute and serve it while fetching a new one (PRD §10). The
 * tags let us drop it earlier (src/catalogue/events.ts). Requests from signed-in customers are never cached.
 */
export function cachePublicly(req: MedusaRequest, res: MedusaResponse, tags: string[]): void {
  if (req.headers.authorization || req.headers.cookie?.includes("connect.sid")) {
    res.setHeader("Cache-Control", "private, no-store")
    return
  }
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300")
  res.setHeader("Cache-Tag", tags.join(","))
}

/**
 * The visitor's address. Behind Cloudflare and Caddy the direct address is always the proxy's, so production names
 * the header that carries the real one (TRUSTED_IP_HEADER). Never trusted unless set: anyone can send a header.
 */
export function clientIp(req: MedusaRequest): string {
  const header = process.env.TRUSTED_IP_HEADER?.toLowerCase()
  const forwarded = header ? req.headers[header] : undefined
  return (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.socket.remoteAddress || "?"
}

let salt = { day: "", value: "" }

/** One visitor on one day, for counting searches. The salt lives only in memory, so nobody can turn it back. */
export function visitorHash(req: MedusaRequest, now = new Date()): string {
  const day = now.toISOString().slice(0, 10)
  if (salt.day !== day) salt = { day, value: randomBytes(16).toString("hex") }
  return createHash("sha256")
    .update(`${salt.value}|${clientIp(req)}|${req.headers["user-agent"] ?? ""}`)
    .digest("hex")
    .slice(0, 16)
}

/** For lists: how many, and how many to skip */
export const pageOf = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}

/** One line that staff write and that is kept for good: it says why, not who the customer is */
export const note = z
  .string()
  .trim()
  .min(3, "Please say why, in a few words")
  .max(200)
  .regex(/^[^\p{Cc}]*$/u, "has characters that can't be used")
