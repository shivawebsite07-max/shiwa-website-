import { describe, expect, it } from "vitest"

import {
  FILTERED,
  isSensitiveKey,
  scrubLogText,
  scrubSentryEvent,
  scrubText,
  scrubValue,
} from "../scrub"

describe("scrubText", () => {
  it.each([
    ["Call 9876543210 now", "Call 98******10 now"],
    ["Call +91 98765 43210 now", "Call 98******10 now"],
    ["Call +91-98765-43210", "Call 98******10"],
    ["Call 09876543210", "Call 98******10"],
    ["Mail priya.sharma@gmail.com please", "Mail [email] please"],
    ["Header Bearer abcdefgh12345678", "Header Bearer [token]"],
    ["jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXZhbHVl end", "jwt [token] end"],
    ["key rzp_test_AbCdEf123456 used", "key [token] used"],
    ["key rzp_live_AbCdEf123456 used", "key [token] used"],
    ["hex 0123456789abcdef0123456789abcdef!", "hex [token]!"],
    ["secret AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd+/== end", "secret [token] end"],
    ["324 Nawada Bazar, New Delhi 110043", "324 Nawada Bazar, New Delhi [pincode]"],
    [
      "connect redis://default:s3cret@cache:6379 failed",
      "connect redis://[credentials]@cache:6379 failed",
    ],
    ["db postgres://shop@10.0.0.5:5432/x", "db postgres://[credentials]@[ip]:5432/x"],
    ["ECONNREFUSED 172.18.0.2:5432", "ECONNREFUSED [ip]:5432"],
    [
      "POST https://api.telegram.org/bot1234567890:AAFakeFakeFakeFakeFakeFakeFakeFake12/sendMessage",
      "POST https://api.telegram.org/bot[token]/sendMessage",
    ],
  ])("%s", (input, output) => {
    expect(scrubText(input)).toBe(output)
  })

  it("leaves ordinary text alone", () => {
    const text =
      "Order SJ-NS-0142 failed after 3 tries at 23 Dec 2026, amount ₹1,24,999 (status 503)"
    expect(scrubText(text)).toBe(text)
    // Version numbers and plain URLs stay readable
    const tech = "Medusa 2.25.1 at https://api.example.com/store/carts, node 22.23.5"
    expect(scrubText(tech)).toBe(tech)
  })

  it("doesn't treat numbers starting 1-5 as phones, or 7-digit numbers as PIN codes", () => {
    expect(scrubText("id 1234567890 n 1234567")).toBe("id 1234567890 n 1234567")
  })
})

describe("a statement of the database (its errors repeat every name and street)", () => {
  it.each([
    [
      `insert into "cart_address" ("first_name", "address_1") values ('Asha Rani', '12, Test Road') - boom`,
      "[database statement]",
    ],
    [
      `Saving failed: update "cart" set "metadata" = 'Asha' where id = 1`,
      "Saving failed: [database statement]",
    ],
    [`select "first_name"\n from "x" where "last_name" = 'Rani' - boom`, "[database statement]"],
    ["delete from x where name = 'Asha'", "[database statement]"],
    ["Please select a colour", "Please select a colour"],
    ["The update of the settings is saved", "The update of the settings is saved"],
  ])("%s", (input, output) => {
    expect(scrubText(input)).toBe(output)
    expect(scrubLogText(input)).toBe(output)
  })

  it("is removed from a Sentry event", () => {
    const value = `insert into "cart_address" ("first_name") values ('Asha Rani') - invalid byte`
    const event = {
      exception: { values: [{ type: "DriverException", value }] },
      breadcrumbs: [{ category: "console", message: value, data: { arguments: [value] } }],
    }
    expect(JSON.stringify(scrubSentryEvent(event))).not.toContain("Asha")
  })
})

describe("scrubLogText", () => {
  it("hides people, and keeps ids and web addresses readable", () => {
    const line =
      "GET /store/payment-collections/pay_col_01KDABCDEFGHJKMNPQRSTVWXYZ/payment-sessions (200) 100000"
    expect(scrubLogText(line)).toBe(line)
    expect(scrubLogText("/admin/customers?q=asha%40example.com and +91 98765 43210")).toBe(
      "/admin/customers?q=[email] and 98******10",
    )
    expect(scrubLogText("x".repeat(20_000)).length).toBe(10_000)
  })
})

describe("isSensitiveKey", () => {
  it.each([
    "phone",
    "customerPhone",
    "billing_address",
    "address_1",
    "email",
    "x-api-key",
    "apiKey",
    "Authorization",
    "cookie",
    "otp_code",
    "pan",
    "PAN",
    "upi_id",
    "bank_account_number",
    "razorpay_signature",
    "password",
    "first_name",
    "ip",
    "ip_address",
    "postal_code",
  ])("%s is sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true)
  })

  it.each(["company", "panel", "id", "status", "amount", "name", "type", "message", "url"])(
    "%s is not",
    (key) => {
      expect(isSensitiveKey(key)).toBe(false)
    },
  )
})

describe("scrubValue", () => {
  it("removes sensitive keys and scrubs strings at any depth, without changing the input", () => {
    const input = {
      order: { id: "order_1", phone: "9876543210", items: [{ note: "call 9876543210" }] },
      headers: { authorization: "Bearer abc", "content-type": "application/json" },
      count: 3,
      ok: true,
      nothing: null,
    }
    expect(scrubValue(input)).toEqual({
      order: { id: "order_1", phone: FILTERED, items: [{ note: "call 98******10" }] },
      headers: { authorization: FILTERED, "content-type": "application/json" },
      count: 3,
      ok: true,
      nothing: null,
    })
    expect(input.order.phone).toBe("9876543210")
  })

  it("keeps Sentry ids, the release and stack-frame locations exactly", () => {
    const hex = "0123456789abcdef0123456789abcdef"
    const sha = "a".repeat(40)
    const frame = {
      filename: "/app/node_modules/.pnpm/x+y_" + "b".repeat(40) + "/index.js",
      lineno: 7,
    }
    expect(scrubValue({ event_id: hex, release: sha, frames: [frame] })).toEqual({
      event_id: hex,
      release: sha,
      frames: [frame],
    })
  })

  it("still scrubs inside an object stored under a kept key", () => {
    expect(scrubValue({ module: { note: "a@example.com" } })).toEqual({
      module: { note: "[email]" },
    })
  })

  it("survives loops and very deep objects", () => {
    const loop: Record<string, unknown> = { a: 1 }
    loop.self = loop
    expect(scrubValue(loop)).toEqual({ a: 1, self: "[Circular]" })

    let deep: Record<string, unknown> = { end: true }
    for (let i = 0; i < 20; i++) deep = { next: deep }
    expect(JSON.stringify(scrubValue(deep))).toContain("[Truncated]")
  })
})

describe("scrubSentryEvent", () => {
  it("drops the request body, cookies, query and user identity", () => {
    const event = {
      event_id: "0123456789abcdef0123456789abcdef",
      message: "Payment failed for priya@example.com, phone 9876543210",
      request: {
        url: "https://shop.example.com/checkout?token=abc&phone=9876543210",
        query_string: "token=abc",
        data: { card: "4111" },
        cookies: { session: "x" },
        method: "POST",
      },
      user: { id: "cus_123", email: "priya@example.com", ip_address: "1.2.3.4" },
      extra: { address: "324 Nawada Bazar" },
    }
    expect(scrubSentryEvent(event)).toEqual({
      event_id: "0123456789abcdef0123456789abcdef",
      message: "Payment failed for [email], phone 98******10",
      request: { url: "https://shop.example.com/checkout", method: "POST" },
      user: { id: "cus_123" },
      extra: { address: FILTERED },
    })
  })

  it("empties a user with no id, and leaves events without request or user alone", () => {
    expect(scrubSentryEvent({ user: { email: "a@example.com" } })).toEqual({ user: {} })
    expect(scrubSentryEvent({ message: "plain" })).toEqual({ message: "plain" })
    expect(scrubSentryEvent({ request: { method: "GET", data: "x" } })).toEqual({
      request: { method: "GET" },
    })
  })
})
