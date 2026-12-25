/**
 * Removes personal data and secrets before anything leaves our servers for an error tracker such as Sentry
 * (Task 2A.5, CLAUDE.md rule 10, PRD §12 "Logs", DPDP). Used by the backend and the storefront.
 *
 * Two layers:
 *  1. Field names: any value under a key that sounds personal or secret (phone, email, address, token,
 *     password, otp, authorization, cookie, pan, upi, account …) is replaced with "[Filtered]".
 *  2. Text patterns, in every other string: Indian phone numbers are masked (98******10), email addresses
 *     become "[email]", bearer tokens, JWTs, Razorpay keys and long secret-looking strings become "[token]",
 *     and 6-digit PIN codes become "[pincode]" (an address in free text usually carries one). User names and
 *     passwords inside URLs, Telegram bot tokens and IPv4 addresses are removed too. A statement of the
 *     database is removed to its end: the driver puts it into its errors with every value (names, streets).
 * No imports, so it runs anywhere (Node, the browser, the edge runtime).
 *
 * The backend keeps an identical copy in apps/backend/src/lib/scrub.ts, because it is compiled to CommonJS
 * and cannot load this TypeScript-only package at run time (docs/adr/0006). A backend test fails if the two
 * files differ, so change this one and copy it over.
 */

export const FILTERED = "[Filtered]"

/** Key names whose values are always removed (compared in lower case, ignoring "_" and "-"). */
const SENSITIVE_KEY_PARTS = [
  "phone",
  "mobile",
  "whatsapp",
  "email",
  "address",
  "street",
  "pincode",
  "postal",
  "zip",
  "landmark",
  "token",
  "secret",
  "password",
  "passwd",
  "otp",
  "authorization",
  "cookie",
  "session",
  "apikey",
  "signature",
  "pan",
  "gstin",
  "aadhaar",
  "upi",
  "vpa",
  "ifsc",
  "account",
  "card",
  "cvv",
  "dob",
  "ipaddress",
]

/** Short key names that are only sensitive as a whole word (so "company" or "panel" are not removed). */
const EXACT_SENSITIVE_KEYS = new Set([
  "pan",
  "ip",
  "first_name",
  "last_name",
  "full_name",
  "customer_name",
  "username",
])

/**
 * Keys whose text is kept exactly: Sentry's own ids (32 hex characters would otherwise look like a secret),
 * the release (a git SHA) and stack-frame locations, which are code, not customer data.
 */
const KEEP_KEYS = new Set([
  "event_id",
  "trace_id",
  "span_id",
  "parent_span_id",
  "release",
  "dist",
  "environment",
  "platform",
  "level",
  "filename",
  "abs_path",
  "module",
  "function",
  "lineno",
  "colno",
  "in_app",
])

export function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase()
  if (EXACT_SENSITIVE_KEYS.has(lower)) return true
  const compact = lower.replace(/[_-]/g, "")
  return SENSITIVE_KEY_PARTS.some((part) => part !== "pan" && compact.includes(part))
}

/** The third part marks what only counts for text that leaves our servers: it also hides our own ids, web addresses and amounts */
type Pattern = [RegExp, (match: string) => string, "outside"?]

const PATTERNS: Pattern[] = [
  // A statement of the database, up to the end of the text
  [
    /\b(?:insert\s+into|delete\s+from|update\s+\S+\s+set|select\s(?=[\s\S]*\sfrom\b)|values\s*\()[\s\S]*/i,
    () => "[database statement]",
  ],
  // User name and password inside a URL, e.g. redis://user:secret@host (connection errors print these)
  [
    /\b[a-z][a-z0-9+.-]*:\/\/[^\s/?#@]+@/gi,
    (m) => `${m.slice(0, m.indexOf("://") + 3)}[credentials]@`,
  ],
  // Telegram bot tokens (digits:letters), e.g. inside an api.telegram.org URL
  [/(?<!\d)\d{5,15}:[A-Za-z0-9_-]{30,64}(?![A-Za-z0-9_-])/g, () => "[token]"],
  // Bearer / Basic credentials in a header copied into a message
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, (m) => `${m.split(/\s+/)[0]} [token]`],
  // JSON Web Tokens
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, () => "[token]"],
  // Razorpay keys and secrets, Medusa publishable keys, and similar prefixed keys
  [/\b(rzp_(live|test)_|pk_|sk_|whsec_)[A-Za-z0-9]{6,}/g, () => "[token]"],
  // Email addresses, also as they are written inside a web address (%40)
  [/[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => "[email]"],
  // Long hex or base64-looking secrets (32+ characters)
  [/\b[A-Fa-f0-9]{32,}\b/g, () => "[token]", "outside"],
  [/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, () => "[token]", "outside"],
  // IPv4 addresses (a customer's IP address is personal data)
  [/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, () => "[ip]"],
  // Indian mobile numbers: optional +91 / 91 / 0, then 10 digits starting 6-9, spaces or dashes allowed
  [
    /(?<![\d+])(?:\+?91[\s-]?|0)?[6-9](?:[\s-]?\d){9}(?![\d])/g,
    (m) => {
      const digits = m.replace(/\D/g, "").slice(-10)
      return `${digits.slice(0, 2)}******${digits.slice(-2)}`
    },
  ],
  // 6-digit Indian PIN codes (first digit 1-9)
  [/(?<![\d*])[1-9]\d{5}(?![\d])/g, () => "[pincode]", "outside"],
]

const LOG_PATTERNS = PATTERNS.filter(([, , where]) => where !== "outside")

const apply = (patterns: Pattern[], text: string) =>
  patterns.reduce((out, [pattern, replace]) => out.replace(pattern, replace), text)

/** Masks personal data and secrets inside a piece of text. */
export function scrubText(text: string): string {
  return apply(PATTERNS, text)
}

/** The same for a line of our own log, where ids and web addresses must stay readable. */
export function scrubLogText(text: string): string {
  return apply(LOG_PATTERNS, text.slice(0, 10_000))
}

/**
 * Returns a copy of any value with sensitive keys removed and every string scrubbed. Handles nested objects,
 * arrays and loops (a repeated object becomes "[Circular]"). Depth is limited to keep it cheap.
 */
export function scrubValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return scrubText(value)
  if (value === null || typeof value !== "object") return value
  if (depth > 12) return "[Truncated]"
  if (seen.has(value)) return "[Circular]"
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1, seen))
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key)) out[key] = FILTERED
    else if (KEEP_KEYS.has(key) && typeof item !== "object") out[key] = item
    else out[key] = scrubValue(item, depth + 1, seen)
  }
  return out
}

/**
 * Cleans a Sentry event (or breadcrumb) before it is sent. Works on the plain object, so this package doesn't
 * depend on Sentry. Removes request bodies, cookies and the user's identity entirely; scrubs everything else.
 */
export function scrubSentryEvent<T extends object>(event: T): T {
  const copy = scrubValue(event) as Record<string, unknown>
  const request = copy.request as Record<string, unknown> | undefined
  if (request && typeof request === "object") {
    delete request.data
    delete request.cookies
    if (typeof request.url === "string") request.url = request.url.split("?")[0]
    delete request.query_string
  }
  if (copy.user && typeof copy.user === "object") {
    // Keep only a random id if one was set on purpose; never email, IP or name
    const id = (copy.user as Record<string, unknown>).id
    copy.user = typeof id === "string" ? { id } : {}
  }
  return copy as T
}
