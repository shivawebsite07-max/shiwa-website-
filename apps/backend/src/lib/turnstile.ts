/**
 * Cloudflare Turnstile, the "are you human" check, on the server (PRD §12, T37). Checked against
 * developers.cloudflare.com/turnstile/get-started/server-side-validation: `secret` and `response` are required, a
 * token works once, and `error-codes` says what was wrong.
 */
import { requireEnv, type Env } from "./env"

export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
const TIMEOUT_MS = 5000

/** "wrong": the visitor should try again. "down": Cloudflare or our key has a problem, not the visitor. */
export type HumanCheck = { result: "human" } | { result: "wrong" | "down"; reasons: string[] }

/** What the visitor's token can be guilty of; every other error is ours or Cloudflare's. */
const VISITOR_ERRORS = ["missing-input-response", "invalid-input-response", "timeout-or-duplicate"]

export async function checkHuman(token: string, ip: string, env: Env): Promise<HumanCheck> {
  const form = new URLSearchParams({
    secret: requireEnv(env, "TURNSTILE_SECRET_KEY"),
    response: token,
  })
  if (ip !== "?") form.set("remoteip", ip)
  let answer: { success?: unknown; "error-codes"?: unknown }
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    answer = (await response.json()) as typeof answer
  } catch {
    return { result: "down", reasons: ["no-answer"] }
  }
  if (answer?.success === true) return { result: "human" }
  const codes = answer?.["error-codes"]
  const reasons = Array.isArray(codes) ? codes.map(String) : []
  const visitor = reasons.length > 0 && reasons.every((reason) => VISITOR_ERRORS.includes(reason))
  return { result: visitor ? "wrong" : "down", reasons }
}

/** Cloudflare's public test secrets (1x…, 2x…, 3x…) answer without checking anybody. */
export const isTestSecret = (secret: string): boolean => /^[123]x0+/.test(secret)
