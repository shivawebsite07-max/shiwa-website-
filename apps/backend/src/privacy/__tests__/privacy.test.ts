import { describe, expect, it } from "vitest"

import { letterId } from "../../lib/letter-id"
import { TEMPLATES } from "../../messaging/templates"
import type { ConsentRow } from "../../modules/privacy/service"
import { preferencesFrom } from "../consent"
import { CURRENT_NOTICE, NOTICE_VERSIONS } from "../notice"
import { blocking, receiverFor } from "../person"
import { RETENTION_RULES } from "../retention"

const at = new Date("2026-12-22T10:00:00Z")
const row = (purpose: ConsentRow["purpose"], action: ConsentRow["action"]): ConsentRow => ({
  purpose,
  action,
  source: "account",
  notice_version: CURRENT_NOTICE,
  created_at: at,
})

describe("preferences", () => {
  it("are no until the customer says yes", () => {
    expect(preferencesFrom([])).toEqual({
      marketing_email: { allowed: false, changed_at: null },
      marketing_whatsapp: { allowed: false, changed_at: null },
    })
    const current = [row("marketing_email", "given"), row("marketing_whatsapp", "withdrawn")]
    expect(preferencesFrom([...current, row("ads_cookies", "given")])).toEqual({
      marketing_email: { allowed: true, changed_at: at },
      marketing_whatsapp: { allowed: false, changed_at: at },
    })
  })

  it("name the newest notice", () => {
    expect(CURRENT_NOTICE).toBe([...NOTICE_VERSIONS].sort().at(-1))
  })
})

describe("receiverFor", () => {
  const both = { email: "a@example.com", phone: "+919812345610" }
  const email = { channel: "email", to: both.email }
  const whatsapp = { channel: "whatsapp", to: both.phone }

  it.each([
    [both, { email: true, whatsapp: true }, email],
    [both, { email: false, whatsapp: true }, whatsapp],
    [{ ...both, email: null }, { email: true, whatsapp: true }, whatsapp],
    [{ ...both, email: null }, { email: true, whatsapp: false }, whatsapp],
    [both, { email: false, whatsapp: false }, email],
    [{ email: null, phone: null }, { email: true, whatsapp: true }, null],
  ])("%j with %j", (person, methods, expected) => {
    expect(receiverFor(person, methods)).toEqual(expected)
  })
})

describe("messages about a deletion", () => {
  it("say what happened in both channels", () => {
    const done = TEMPLATES.account_deleted
    expect(done.email({}).text).toContain("personal data are deleted")
    expect(done.whatsapp({})).toEqual({ name: "sj_account_deleted", components: { body: [] } })
    const not = TEMPLATES.account_not_deleted
    expect(not.email({ orders: "10482, 10490" }).html).toContain("<p>We couldn't delete")
    expect(not.whatsapp({ orders: "10482" }).components.body).toEqual(["10482"])
    expect(not.params.safeParse({ orders: "<b>1</b>" }).success).toBe(false)
    expect(TEMPLATES.deletion_code.email({ code: "482913", minutes: 5 }).subject).toBe(
      "Your Shiva Jewel account deletion code",
    )
  })
})

it("lists every kind of data that PRD §19 gives a time", () => {
  expect(RETENTION_RULES.map(({ name }) => name)).toEqual([
    "message_log",
    "guest_orders_after_deletion",
    "order_checks",
    "cart_coupons",
    "cart_extras",
    "cart_store_credit",
    "checkout_holds",
    "payment_events",
    "reconciliation_runs",
    "logins",
    "search_log",
    "guest_carts",
    "lost_replacements",
    "visitor_choices",
    "invoices",
    "application_logs",
    "return_media",
    "unused_uploads",
    "cod_bank_details",
  ])
})

describe("other new messages", () => {
  it("accept only a plain web address as the link to agree to offers", () => {
    const { params, email, whatsapp } = TEMPLATES.confirm_marketing
    const link = "https://shop.example.com/offers#abc_-123"
    expect(params.safeParse({ link }).success).toBe(true)
    for (const bad of ['https://a.example/"><b>', "javascript:alert(1)", "https://a.example/ x"]) {
      expect(params.safeParse({ link: bad }).success).toBe(false)
    }
    expect(email({ link }).html).toContain(`href="${link}"`)
    expect(() => whatsapp({ link })).toThrow("not_set_up")
  })
  it("say which login detail changed", () => {
    const { email, whatsapp } = TEMPLATES.contact_changed
    expect(email({ what: "mobile number" }).text).toContain("The mobile number for logging in")
    expect(whatsapp({ what: "email address" }).components.body).toEqual(["email address"])
  })
})

describe("orders that stop a deletion", () => {
  it("are open and certainly the customer's", () => {
    const order = { id: "o", open: true, proven: true }
    const orders = [
      { ...order, number: "1" },
      { ...order, number: "2", open: false },
      { ...order, number: "3", proven: false },
    ]
    expect(blocking(orders)).toEqual(["1"])
  })
})

it("makes ids without digits, so they fit in a message key", () => {
  expect(letterId("erase")).toMatch(/^erase_[a-p]{32}$/)
  expect(letterId("erase")).not.toBe(letterId("erase"))
})
