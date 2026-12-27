import { describe, expect, it } from "vitest"
import { EnvError } from "../env"
import {
  appEnv,
  assertNoLiveKeys,
  assertNoTestPage,
  assertRealStorage,
  findLiveKeys,
} from "../live-key-guard"

describe("appEnv", () => {
  it("defaults to development", () => {
    expect(appEnv({})).toBe("development")
    expect(appEnv({ APP_ENV: "  " })).toBe("development")
  })
  it.each(["development", "staging", "production", "STAGING"])("accepts %s", (value) => {
    expect(appEnv({ APP_ENV: value })).toBe(value.toLowerCase())
  })
  it("refuses unknown names", () => {
    expect(() => appEnv({ APP_ENV: "prod" })).toThrow(EnvError)
  })
  it("must be explicit when NODE_ENV=production", () => {
    expect(() => appEnv({ NODE_ENV: "production" })).toThrow(/APP_ENV must be set/)
    expect(appEnv({ NODE_ENV: "production", APP_ENV: "staging" })).toBe("staging")
  })
})

describe("findLiveKeys", () => {
  it("finds nothing in a test setup", () => {
    expect(
      findLiveKeys({
        RAZORPAY_KEY_ID: "rzp_test_FAKE123",
        RAZORPAY_KEY_SECRET: "fake",
        CASHFREE_APP_ID: "TEST1234",
        CASHFREE_ENV: "sandbox",
      }),
    ).toEqual([])
  })

  it("flags a live Razorpay key id", () => {
    expect(findLiveKeys({ RAZORPAY_KEY_ID: "rzp_live_ABC" })).toEqual([
      { setting: "RAZORPAY_KEY_ID", provider: "Razorpay" },
    ])
  })

  it("fails closed: a Razorpay key id that is not a test key is refused", () => {
    expect(findLiveKeys({ RAZORPAY_KEY_ID: "something-else" })).toHaveLength(1)
  })

  it("flags a live Razorpay key pasted into any other setting, once per setting", () => {
    expect(
      findLiveKeys({ SOME_OTHER: "x RZP_LIVE_abc", NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_live_1" }),
    ).toEqual([
      { setting: "NEXT_PUBLIC_RAZORPAY_KEY_ID", provider: "Razorpay" },
      { setting: "SOME_OTHER", provider: "Razorpay" },
    ])
  })

  it("flags Cashfree production settings", () => {
    expect(findLiveKeys({ CASHFREE_APP_ID: "PROD123", CASHFREE_ENV: "PRODUCTION" })).toEqual([
      { setting: "CASHFREE_APP_ID", provider: "Cashfree" },
      { setting: "CASHFREE_ENV", provider: "Cashfree" },
    ])
  })

  it("ignores unset and blank settings", () => {
    expect(findLiveKeys({ RAZORPAY_KEY_ID: " ", CASHFREE_APP_ID: undefined })).toEqual([])
  })
})

describe("assertNoLiveKeys", () => {
  it("lets a development backend with test keys start", () => {
    expect(() => assertNoLiveKeys({ RAZORPAY_KEY_ID: "rzp_test_x" })).not.toThrow()
  })

  it.each(["development", "staging"])("refuses live keys when APP_ENV=%s", (where) => {
    expect(() => assertNoLiveKeys({ APP_ENV: where, RAZORPAY_KEY_ID: "rzp_live_x" })).toThrow(
      EnvError,
    )
  })

  it("names the setting but never prints the key", () => {
    // Fake value, built from parts so the secret scanner doesn't mistake it for a real key
    const fakeLiveKey = ["rzp", "live", "FAKE0000NOTREAL"].join("_")
    let message = ""
    try {
      assertNoLiveKeys({ RAZORPAY_KEY_ID: fakeLiveKey })
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain("RAZORPAY_KEY_ID (Razorpay)")
    expect(message).toContain('APP_ENV is "development"')
    expect(message).not.toContain("VERYSECRET42")
  })

  it("allows live keys in production", () => {
    expect(() =>
      assertNoLiveKeys({ APP_ENV: "production", RAZORPAY_KEY_ID: "rzp_live_x" }),
    ).not.toThrow()
  })
})

describe("where files are kept", () => {
  it("the real shop doesn't start with a folder of the server", () => {
    for (const FILE_STORAGE of [undefined, "", "local"]) {
      expect(() => assertRealStorage({ APP_ENV: "production", FILE_STORAGE })).toThrow(EnvError)
    }
    expect(() => assertRealStorage({ APP_ENV: "production", FILE_STORAGE: "s3" })).not.toThrow()
    expect(() => assertRealStorage({ APP_ENV: "development" })).not.toThrow()
  })
})

describe("the test page for payments (docs/adr/0031)", () => {
  it("stops the real shop from starting with it", () => {
    expect(() => assertNoTestPage({ APP_ENV: "production", DEV_HARNESS: "true" })).toThrow(EnvError)
    expect(() => assertNoTestPage({ APP_ENV: "production", DEV_HARNESS: "false" })).not.toThrow()
    expect(() => assertNoTestPage({ APP_ENV: "production" })).not.toThrow()
  })

  it.each(["development", "staging"])("is allowed when APP_ENV=%s", (where) => {
    expect(() => assertNoTestPage({ APP_ENV: where, DEV_HARNESS: "true" })).not.toThrow()
  })
})
