import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { mswServer } from "../../../tests/helpers/msw"
import { SITEVERIFY_URL, checkHuman, isTestSecret } from "../turnstile"

const env = { TURNSTILE_SECRET_KEY: "fake-secret" }
const answering = (body: object | string, status = 200) => {
  const seen: Record<string, string>[] = []
  mswServer.use(
    http.post(SITEVERIFY_URL, async ({ request }) => {
      seen.push(Object.fromEntries(new URLSearchParams(await request.text())))
      return typeof body === "string"
        ? new HttpResponse(body, { status })
        : HttpResponse.json(body, { status })
    }),
  )
  return seen
}
afterEach(() => vi.restoreAllMocks())

describe("checkHuman", () => {
  it("sends the secret, the token and the visitor's address", async () => {
    const seen = answering({ success: true, "error-codes": [] })
    expect(await checkHuman("token-1", "203.0.113.5", env)).toEqual({ result: "human" })
    expect(seen).toEqual([{ secret: "fake-secret", response: "token-1", remoteip: "203.0.113.5" }])
  })

  it("leaves an unknown address out", async () => {
    const seen = answering({ success: true })
    await checkHuman("token-1", "?", env)
    expect(seen[0]).not.toHaveProperty("remoteip")
  })

  it.each([
    ["wrong", ["invalid-input-response"]],
    ["wrong", ["timeout-or-duplicate"]],
    ["down", ["invalid-input-secret"]],
    ["down", ["internal-error"]],
    ["down", ["timeout-or-duplicate", "invalid-input-secret"]],
    ["down", []],
  ])("says %s for %j", async (result, codes) => {
    answering({ success: false, "error-codes": codes })
    expect(await checkHuman("t", "?", env)).toEqual({ result, reasons: codes })
  })

  it.each([
    ["a page instead of data", "<html>error</html>", 502],
    ["success as a word", { success: "true" }, 200],
  ])("never lets anybody through on %s", async (_what, body, status) => {
    answering(body, status)
    expect((await checkHuman("t", "?", env)).result).toBe("down")
  })

  it("never lets anybody through when Cloudflare can't be reached", async () => {
    mswServer.use(http.post(SITEVERIFY_URL, () => HttpResponse.error()))
    expect(await checkHuman("t", "?", env)).toEqual({ result: "down", reasons: ["no-answer"] })
  })
})

it("knows Cloudflare's public test secrets", () => {
  expect(isTestSecret("1x0000000000000000000000000000000AA")).toBe(true)
  expect(isTestSecret("2x0000000000000000000000000000000AA")).toBe(true)
  expect(isTestSecret("0x4AAAAAAAfakefakefake")).toBe(false)
})
