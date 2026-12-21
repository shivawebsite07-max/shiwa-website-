// Helpers for the dev webhook tunnel (Task 2A.4). Used by scripts/dev.mjs (`pnpm tunnel:up`, `tunnel:down`,
// `tunnel:check`); pure functions so scripts/tunnel-lib.test.mjs can test them without Docker.

/** The webhook paths each service will call. The routes themselves come in Phases 6, 9 and 10. */
export const WEBHOOKS = [
  { service: "Razorpay (TEST mode dashboard)", path: "/hooks/razorpay", phase: "Phase 6" },
  // Shiprocket refuses webhook URLs containing "shiprocket", "kartrocket", "sr" or "kr" (to confirm on
  // Shiprocket's webhook settings page), so its path is /hooks/courier.
  { service: "Shiprocket (Settings → API → Webhooks)", path: "/hooks/courier", phase: "Phase 9" },
  {
    service: "Meta WhatsApp (App → WhatsApp → Configuration)",
    path: "/hooks/whatsapp",
    phase: "Phase 10",
  },
  { service: "Cashfree (sandbox → Developers → Webhooks)", path: "/hooks/cashfree", phase: "Phase 16" },
]

/**
 * Finds the quick-tunnel address in cloudflared's log, e.g. https://two-words-three.trycloudflare.com.
 * Real addresses are several words joined by dashes; this skips cloudflared's own sign-up endpoint
 * (https://api.trycloudflare.com), which appears in error lines.
 */
export function findTunnelUrl(log) {
  const matches = log.match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com\b/g)
  return matches ? matches[matches.length - 1] : null
}

/** cloudflared's error line when it can't get a quick tunnel (no internet, Cloudflare busy or blocked). */
export function findTunnelError(log) {
  const match = log.match(/failed to request quick Tunnel[^\n]*/)
  return match ? match[0] : null
}

/** What the gate must answer for each path: only /hooks/* reaches the backend. */
export const GATE_EXPECTATIONS = [
  { path: "/hooks/ping", status: 200, why: "webhook test route reaches the backend" },
  { path: "/store/products", status: 404, why: "store API is not reachable" },
  { path: "/admin/users", status: 404, why: "admin API is not reachable" },
  { path: "/app", status: 404, why: "admin dashboard is not reachable" },
  { path: "/auth/user/emailpass", status: 404, why: "login is not reachable" },
  { path: "/health", status: 404, why: "health check is not reachable" },
  { path: "/", status: 404, why: "nothing else is reachable" },
  { path: "/hooks", status: 404, why: "only paths under /hooks/ pass" },
  { path: "/hooks/../store/products", status: 404, why: "path tricks are refused", raw: true },
  {
    path: "/hooks/%2e%2e/store/products",
    status: 404,
    why: "encoded path tricks are refused",
    raw: true,
  },
  { path: "/HOOKS/ping", status: 404, why: "the match is exact" },
]

/** Compares answers with GATE_EXPECTATIONS. Returns one line per problem; empty means the gate is safe. */
export function gateProblems(results) {
  const problems = []
  for (const expected of GATE_EXPECTATIONS) {
    const got = results.find((r) => r.path === expected.path)
    if (!got) problems.push(`${expected.path}: no answer recorded`)
    else if (got.status !== expected.status)
      problems.push(
        `${expected.path}: expected ${expected.status} (${expected.why}), got ${got.status}`,
      )
  }
  return problems
}

/** The text `pnpm tunnel:up` prints: the address and the URLs to paste into each dashboard. */
export function webhookInstructions(baseUrl) {
  const lines = [
    `Tunnel address (changes every time the tunnel starts): ${baseUrl}`,
    "",
    "Paste these into each TEST dashboard (re-paste after every tunnel:up):",
    ...WEBHOOKS.map((w) => `  ${w.service}: ${baseUrl}${w.path}   (route built in ${w.phase})`),
    "",
    `Check it: curl ${baseUrl}/hooks/ping   (should answer {"ok":true,...})`,
    "Stop it when you finish testing: pnpm tunnel:down",
  ]
  return lines.join("\n")
}
