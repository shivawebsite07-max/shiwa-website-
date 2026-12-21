import { HttpResponse, http } from "msw"
import { describe, expect, it } from "vitest"
import { mswServer } from "./msw"

describe("fake external services (msw)", () => {
  it("answers a request with a handler added in the test", async () => {
    mswServer.use(
      http.get("https://api.example.test/ping", () =>
        HttpResponse.json({ ok: true }, { status: 200 }),
      ),
    )
    const response = await fetch("https://api.example.test/ping")
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it("blocks any request that has no handler, so tests never reach real services", async () => {
    const error: unknown = await fetch("https://api.example.test/not-mocked").catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(TypeError)
    // The cause names msw, which proves msw refused it (not a DNS or network failure)
    expect(String((error as Error & { cause?: unknown }).cause)).toMatch(
      /\[MSW\].*onUnhandledFrame/,
    )
  })
})
