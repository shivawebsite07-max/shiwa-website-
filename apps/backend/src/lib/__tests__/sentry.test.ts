import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it, vi } from "vitest"
import type { ErrorEvent } from "@sentry/node"
import { EnvError } from "../env"
import { DATA_COLLECTION, reportRequestError, sentryOptions } from "../sentry"

const DSN = "https://abc123@o1.ingest.de.sentry.io/4500000000000001"

describe("sentryOptions", () => {
  it("stays off without a DSN, and on a laptop unless SENTRY_ENABLED=true", () => {
    expect(sentryOptions({})).toBeNull()
    expect(sentryOptions({ APP_ENV: "production", NODE_ENV: "production" })).toBeNull()
    expect(sentryOptions({ SENTRY_DSN: DSN })).toBeNull()
    expect(sentryOptions({ SENTRY_DSN: DSN, SENTRY_ENABLED: "false" })).toBeNull()
    expect(sentryOptions({ SENTRY_DSN: DSN, SENTRY_ENABLED: "true" })?.environment).toBe(
      "development",
    )
  })

  it("turns on for staging and production with the environment and release", () => {
    const options = sentryOptions({ SENTRY_DSN: DSN, APP_ENV: "staging", GIT_SHA: "6f6fa80" })
    expect(options).toMatchObject({
      dsn: DSN,
      environment: "staging",
      release: "6f6fa80",
      sampleRate: 1,
      tracesSampleRate: 0,
      dataCollection: DATA_COLLECTION,
    })
    expect(
      sentryOptions({
        SENTRY_DSN: DSN,
        APP_ENV: "production",
        SENTRY_RELEASE: "abc",
        GIT_SHA: "def",
      })?.release,
    ).toBe("abc")
    expect(sentryOptions({ SENTRY_DSN: DSN, APP_ENV: "production" })?.release).toBeUndefined()
  })

  it("collects no personal data automatically", () => {
    const { frameContextLines, httpBodies, ...rest } = DATA_COLLECTION
    expect(httpBodies).toEqual([])
    expect(frameContextLines).toBe(5)
    expect(JSON.stringify(rest)).not.toContain("true")
  })

  it("reads the traces sample rate and refuses bad values", () => {
    const base = { SENTRY_DSN: DSN, APP_ENV: "production" }
    expect(sentryOptions({ ...base, SENTRY_TRACES_SAMPLE_RATE: "0.05" })?.tracesSampleRate).toBe(
      0.05,
    )
    for (const bad of ["2", "-0.1", "lots"]) {
      expect(() => sentryOptions({ ...base, SENTRY_TRACES_SAMPLE_RATE: bad })).toThrow(EnvError)
    }
  })

  it("refuses a malformed DSN or release without echoing it", () => {
    try {
      sentryOptions({ SENTRY_DSN: "http://secret-looking-value", APP_ENV: "production" })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError)
      expect(String(error)).not.toContain("secret-looking-value")
    }
    expect(() =>
      sentryOptions({ SENTRY_DSN: DSN, APP_ENV: "staging", GIT_SHA: "bad sha;rm" }),
    ).toThrow(EnvError)
  })

  it("scrubs events and breadcrumbs before sending", () => {
    const options = sentryOptions({ SENTRY_DSN: DSN, APP_ENV: "production" })!
    const event = {
      message: "Order failed for priya@example.com, phone 9876543210",
      request: {
        url: "https://api.example.com/store/carts?token=abc",
        data: { address: "324 Nawada Bazar" },
      },
      user: { id: "cus_01", email: "priya@example.com", ip_address: "1.2.3.4" },
    } as unknown as ErrorEvent
    expect(options.beforeSend!(event, {})).toEqual({
      message: "Order failed for [email], phone 98******10",
      request: { url: "https://api.example.com/store/carts" },
      user: { id: "cus_01" },
    })
    expect(options.beforeBreadcrumb!({ message: "otp sent", data: { otp: "123456" } })).toEqual({
      message: "otp sent",
      data: { otp: "[Filtered]" },
    })
  })
})

describe("reportRequestError", () => {
  it("reports only 5xx errors, tagged with method and route pattern", () => {
    const capture = vi.fn()
    const error = new Error("db down")
    expect(reportRequestError(error, 400, { method: "POST" }, capture)).toBe(false)
    expect(reportRequestError(error, 404, { method: "GET" }, capture)).toBe(false)
    expect(capture).not.toHaveBeenCalled()

    expect(
      reportRequestError(
        error,
        500,
        { method: "GET", route: { path: "/store/orders/:id" } },
        capture,
      ),
    ).toBe(true)
    expect(capture).toHaveBeenLastCalledWith(error, {
      tags: { method: "GET", route: "/store/orders/:id" },
    })
    reportRequestError(error, 503, {}, capture)
    expect(capture).toHaveBeenLastCalledWith(error, {
      tags: { method: "unknown", route: "unknown" },
    })
  })
})

describe("scrub.ts copy", () => {
  it("is identical to packages/shared/src/scrub.ts (change the shared one, then copy it here)", () => {
    const read = (relative: string) =>
      readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8")
    expect(read("../scrub.ts")).toBe(read("../../../../../packages/shared/src/scrub.ts"))
  })
})
