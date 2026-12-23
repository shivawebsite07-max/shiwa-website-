import { describe, expect, it } from "vitest"

import { SETTINGS } from "../../settings"
import { dailyShare, mailboxOf, networkOf } from "../codes"
import { assertLoginSettings } from "../config"
import { maskReceiver, readReceiver } from "../receiver"

describe("readReceiver", () => {
  it("gives one spelling for one address", () => {
    expect(readReceiver({ email: " Priya@Example.COM " })).toEqual({
      channel: "email",
      to: "priya@example.com",
    })
    expect(readReceiver({ phone: "098123 45610" })).toEqual({
      channel: "whatsapp",
      to: "+919812345610",
    })
  })
  it.each([
    {},
    { email: "a@example.com", phone: "9812345610" },
    { email: "priya" },
    { email: "" },
    { email: "a@example.com\nbcc: b@example.com" },
    { phone: "+14155550123" },
  ])("refuses %j", (input) => expect(() => readReceiver(input)).toThrow())
  it("is masked for logs", () => {
    expect(maskReceiver({ channel: "whatsapp", to: "+919812345610" })).toBe("98******10")
    expect(maskReceiver({ channel: "email", to: "priya@example.com" })).toBe("pr***@example.com")
  })
})

describe("networkOf", () => {
  it.each([
    ["203.0.113.5", "203.0.113.5"],
    ["::ffff:203.0.113.5", "203.0.113.5"],
    ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2"],
    ["2001:0DB8:0001:0002::1", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
    ["?", "?"],
  ])("%s counts as %s", (ip, network) => expect(networkOf(ip)).toBe(network))
})

describe("mailboxOf", () => {
  it.each([
    ["priya@example.com", "priya@example.com"],
    ["priya+shop@example.com", "priya@example.com"],
    ["priya+a+b@example.com", "priya@example.com"],
    ["p.riya@example.com", "p.riya@example.com"],
    ["p.ri.ya+1@gmail.com", "priya@gmail.com"],
    ["p.riya@googlemail.com", "priya@gmail.com"],
    ["+all@example.com", "+all@example.com"],
  ])("%s counts as %s", (email, mailbox) => expect(mailboxOf(email)).toBe(mailbox))
})

describe("dailyShare", () => {
  it.each([
    [300, 270, 150],
    [5000, 4950, 2500],
    [5, 5, 2],
  ])("of %i leaves a part for customers who are logged in", (perDay, login, marketing) => {
    expect(dailyShare("login", perDay)).toBe(login)
    expect(dailyShare("confirm_marketing", perDay)).toBe(marketing)
    for (const purpose of [
      "confirm_change",
      "add_contact",
      "order_details",
      "delete_account",
    ] as const) {
      expect(dailyShare(purpose, perDay)).toBe(perDay)
    }
  })
})

describe("assertLoginSettings", () => {
  const live = {
    APP_ENV: "production",
    TURNSTILE_SECRET_KEY: "0x4AAAAAAAfakefakefake",
    TRUSTED_IP_HEADER: "x-visitor-ip",
    STOREFRONT_URL: "https://shop.example.com",
  }
  it("lets the live shop start with its own key and the visitors' addresses", () => {
    expect(() => assertLoginSettings(live)).not.toThrow()
  })
  it.each([
    [{ TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" }, "test key"],
    [{ TURNSTILE_SECRET_KEY: undefined }, "TURNSTILE_SECRET_KEY"],
    [{ TRUSTED_IP_HEADER: "" }, "TRUSTED_IP_HEADER"],
    [{ STOREFRONT_URL: "" }, "STOREFRONT_URL"],
    [{ STOREFRONT_URL: "http://shop.example.com" }, "STOREFRONT_URL"],
    [{ STOREFRONT_URL: "https://shop.example.com/x" }, "STOREFRONT_URL"],
  ])("stops the live shop with %j", (change, message) => {
    expect(() => assertLoginSettings({ ...live, ...change })).toThrow(message)
  })
  it("asks for nothing on the owner's computer", () => {
    expect(() => assertLoginSettings({ APP_ENV: "development" })).not.toThrow()
  })
})

it("has the owner's limits as defaults, and WhatsApp login off", () => {
  expect(SETTINGS.login_codes.parse({})).toEqual({
    per_receiver_10_min: 3,
    per_receiver_day: 10,
    per_ip_hour: 20,
    email_per_day: 300,
    whatsapp_per_day: 500,
    whatsapp_login: false,
    code_valid_minutes: 5,
    code_max_attempts: 5,
    stay_logged_in_days: 30,
    order_details_minutes: 30,
  })
})

it.each([
  ["code_valid_minutes", 2, 15],
  ["code_max_attempts", 3, 10],
  ["stay_logged_in_days", 1, 90],
  ["order_details_minutes", 5, 120],
])("%s can't be set to something unsafe", (name, least, most) => {
  const ok = (value: unknown) => SETTINGS.login_codes.safeParse({ [name]: value }).success
  expect([least, most].map(ok)).toEqual([true, true])
  expect([least - 1, most + 1, least + 0.5, String(least), null].map(ok)).toEqual(
    Array(5).fill(false),
  )
})
