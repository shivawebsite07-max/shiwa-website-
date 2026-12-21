import { describe, expect, it } from "vitest"
import { SENTRY_DATA_COLLECTION, sentryBaseOptions } from "../sentry-config"

const dsn = "https://abc123@o1.ingest.de.sentry.io/4500000000000001"

describe("sentryBaseOptions", () => {
  it("stays off without a valid DSN, and in development unless enabled", () => {
    expect(sentryBaseOptions({})).toBeNull()
    expect(sentryBaseOptions({ dsn: "not a dsn", appEnv: "production" })).toBeNull()
    expect(sentryBaseOptions({ dsn })).toBeNull()
    expect(sentryBaseOptions({ dsn, appEnv: "nonsense" })).toBeNull()
    expect(sentryBaseOptions({ dsn, enabled: "TRUE" })?.environment).toBe("development")
  })

  it("uses the environment, release and sample rate", () => {
    expect(
      sentryBaseOptions({ dsn, appEnv: "Production", release: "6f6fa80", tracesSampleRate: "0.1" }),
    ).toMatchObject({
      dsn,
      environment: "production",
      release: "6f6fa80",
      sampleRate: 1,
      tracesSampleRate: 0.1,
      dataCollection: SENTRY_DATA_COLLECTION,
    })
  })

  it("ignores a bad release or sample rate instead of breaking the shop", () => {
    const options = sentryBaseOptions({
      dsn,
      appEnv: "staging",
      release: "bad release!",
      tracesSampleRate: "5",
    })
    expect(options?.release).toBeUndefined()
    expect(options?.tracesSampleRate).toBe(0)
    expect(
      sentryBaseOptions({ dsn, appEnv: "staging", tracesSampleRate: "x" })?.tracesSampleRate,
    ).toBe(0)
  })

  it("collects nothing personal and scrubs what is sent", () => {
    const { frameContextLines, httpBodies, ...rest } = SENTRY_DATA_COLLECTION
    expect(httpBodies).toEqual([])
    expect(frameContextLines).toBe(5)
    expect(JSON.stringify(rest)).not.toContain("true")

    const options = sentryBaseOptions({ dsn, appEnv: "production" })!
    expect(
      options.beforeSend({ message: "call 9876543210", user: { email: "a@example.com" } }),
    ).toEqual({
      message: "call 98******10",
      user: {},
    })
    expect(options.beforeBreadcrumb({ data: { token: "abc" } })).toEqual({
      data: { token: "[Filtered]" },
    })
  })
})
