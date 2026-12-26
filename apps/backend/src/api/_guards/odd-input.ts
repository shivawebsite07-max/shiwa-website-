/**
 * Odd input that neither Medusa nor our own checks look at, and that the database then refuses with an error (rule 8; ADR 0033): a null
 * character anywhere, a page below zero, and a date that is none. It is the sender's mistake, so the answer is 400 and never 500.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/** The null character, and half of a character that needs two: the database has no place for either */
const NOT_ALLOWED = /[\0\p{Surrogate}]/u
const PAGE_FIELDS = ["limit", "offset"]
/** Our own search takes anything typed as plain words, and drops such characters itself (`normaliseText`, SR-01) */
const OWN_SEARCH = /^\/store\/search(?:\/suggest)?\/?$/
/** What the admin and the documentation send: "2026-12-26" or "2026-12-26T10:00:00.000Z" */
const DATE =
  /^((?:19|20|21)\d\d-\d\d-\d\d)(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:?\d\d)?)?$/

/** Not recursive: a small body can be nested deep enough to use up the stack */
function hasBadCharacter(value: unknown): boolean {
  const left = [value]
  while (left.length > 0) {
    const next = left.pop()
    if (typeof next === "string") {
      if (NOT_ALLOWED.test(next)) return true
    } else if (next && typeof next === "object" && !Buffer.isBuffer(next)) {
      for (const [name, inside] of Object.entries(next)) left.push(name, inside)
    }
  }
  return false
}

function isDate(text: string): boolean {
  const [, day] = DATE.exec(text) ?? []
  if (!day || Number.isNaN(Date.parse(text))) return false
  // JavaScript takes 30 February for 2 March; the database doesn't
  return new Date(`${day}T00:00:00Z`).toISOString().startsWith(day)
}

/** "created_at[$gte]=…" arrives as { $gte: "…" }, sometimes inside "$and" */
function badDate(value: unknown, depth = 0): boolean {
  if (typeof value === "string") return value !== "null" && !isDate(value)
  if (!value || typeof value !== "object" || depth > 5) return false
  return Object.entries(value).some(
    ([operator, inside]) => operator !== "$exists" && badDate(inside, depth + 1),
  )
}

/** The sentence for the sender, or null when nothing is odd. */
export function oddInput(request: { path: string; query: unknown; body: unknown }): string | null {
  let path = request.path
  try {
    path = decodeURIComponent(path)
  } catch {
    return "This address is not valid."
  }
  const query = (request.query ?? {}) as Record<string, unknown>
  const looked = OWN_SEARCH.test(path) ? { ...query, q: "" } : query
  if (hasBadCharacter([path, looked, request.body])) {
    return "This contains a character that is not allowed."
  }
  for (const [name, value] of Object.entries(query)) {
    if (PAGE_FIELDS.includes(name) && [value].flat().some((one) => Number(one) < 0)) {
      return `${name} can't be below 0.`
    }
    if (name.endsWith("_at") && badDate(value)) return `${name} is not a date.`
  }
  return null
}

export function refuseOddInput(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  const problem = oddInput({
    path: `${req.baseUrl}${req.path}`,
    query: req.query,
    body: req.body,
  })
  if (!problem) return next()
  res.setHeader("Cache-Control", "no-store")
  res.status(400).json({ type: "invalid_data", message: problem })
}
