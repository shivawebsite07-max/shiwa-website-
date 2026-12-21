import assert from "node:assert/strict"
import { test } from "node:test"

import {
  GATE_EXPECTATIONS,
  WEBHOOKS,
  findTunnelError,
  findTunnelUrl,
  gateProblems,
  webhookInstructions,
} from "./tunnel-lib.mjs"

test("finds the quick-tunnel address in cloudflared's log (the last one wins)", () => {
  const log = [
    "INF Requesting new quick Tunnel on trycloudflare.com...",
    "INF |  https://old-words-here.trycloudflare.com  |",
    "INF |  https://cool-river-stone-lamp.trycloudflare.com  |",
  ].join("\n")
  assert.equal(findTunnelUrl(log), "https://cool-river-stone-lamp.trycloudflare.com")
  assert.equal(findTunnelUrl("starting..."), null)
  assert.equal(findTunnelUrl("https://evil.example.com/?x=.trycloudflare.com"), null)
})

test("ignores cloudflared's own endpoint in an error line and reports the error", () => {
  const log = [
    "INF Requesting new quick Tunnel on trycloudflare.com...",
    'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: no such host',
  ].join("\n")
  assert.equal(findTunnelUrl(log), null)
  assert.match(findTunnelError(log) ?? "", /^failed to request quick Tunnel: Post/)
  assert.equal(findTunnelError("all good"), null)
})

test("the gate is safe only when /hooks/* passes and everything else is 404", () => {
  const good = GATE_EXPECTATIONS.map((e) => ({ path: e.path, status: e.status }))
  assert.deepEqual(gateProblems(good), [])

  const leaky = good.map((r) => (r.path === "/store/products" ? { ...r, status: 200 } : r))
  assert.deepEqual(gateProblems(leaky), [
    "/store/products: expected 404 (store API is not reachable), got 200",
  ])
  assert.deepEqual(gateProblems(good.slice(1)), ["/hooks/ping: no answer recorded"])
})

test("every expectation other than the ping route is a 404", () => {
  for (const e of GATE_EXPECTATIONS) {
    assert.equal(e.status, e.path === "/hooks/ping" ? 200 : 404, e.path)
  }
})

test("webhook paths live under /hooks/ and avoid words Shiprocket refuses", () => {
  for (const w of WEBHOOKS) {
    assert.match(w.path, /^\/hooks\/[a-z]+$/)
  }
  // Same four as infra/cloudflare/README-2A.md part 5
  assert.deepEqual(
    WEBHOOKS.map((w) => w.path),
    ["/hooks/razorpay", "/hooks/courier", "/hooks/whatsapp", "/hooks/cashfree"],
  )
  const courier = WEBHOOKS.find((w) => w.service.startsWith("Shiprocket"))
  assert.ok(courier)
  assert.doesNotMatch(courier.path, /shiprocket|kartrocket|sr|kr/i)
})

test("instructions list every dashboard URL on the tunnel address", () => {
  const text = webhookInstructions("https://a-b.trycloudflare.com")
  for (const w of WEBHOOKS)
    assert.ok(text.includes(`https://a-b.trycloudflare.com${w.path}`), w.path)
  assert.ok(text.includes("pnpm tunnel:down"))
})
