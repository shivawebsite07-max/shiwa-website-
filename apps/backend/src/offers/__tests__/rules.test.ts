/** Coupon rules without a database (Task 5.5; OF-01, OF-03, CO-13, T08). */
import { describe, expect, it } from "vitest"

import {
  couponConditions,
  couponLabel,
  couponProblem,
  discountIsRight,
  onlineSaving,
  onlineSavingText,
  showCoupon,
  withinReach,
  type Coupon,
  type CouponFacts,
  type DiscountedLine,
} from "../rules"

const now = new Date("2026-12-23T12:00:00Z")
const base: Coupon = {
  promotion_id: "promo_1",
  code: "TEN",
  title: "10% off everything",
  kind: "percent",
  value_bp: 1000,
  value_paise: 0,
  buy_quantity: 0,
  get_quantity: 0,
  active: true,
  listed: true,
  starts_at: null,
  ends_at: null,
  min_order_paise: 0,
  first_order_only: false,
  online_only: false,
  per_customer_limit: null,
  total_limit: null,
  category_ids: [],
  category_names: [],
}
const cart: CouponFacts = {
  pieces_paise: 80_000,
  matching_pieces: 2,
  delivery_is_free: false,
  payment: null,
  uses: 0,
  own_uses: 0,
  ordered_before: false,
  now,
}
const problem = (coupon: Partial<Coupon>, facts: Partial<CouponFacts> = {}) =>
  couponProblem({ ...base, ...coupon }, { ...cart, ...facts })

describe("couponProblem (T08)", () => {
  it.each<[string, Partial<Coupon>, Partial<CouponFacts>, string | null, string]>([
    ["fits", {}, {}, null, ""],
    ["is switched off", { active: false }, {}, "unknown", "isn't valid"],
    [
      "hasn't started",
      { starts_at: new Date("2026-12-24T18:30:00Z") },
      {},
      "not_started",
      "starts on 25 Dec 2026, 00:00 IST",
    ],
    ["starts now", { starts_at: now }, {}, null, ""],
    ["ends now", { ends_at: now }, {}, "expired", "ended on 23 Dec 2026, 17:30 IST"],
    ["ends in a moment", { ends_at: new Date(now.getTime() + 1) }, {}, null, ""],
    ["has a use left", { total_limit: 5 }, { uses: 4 }, null, ""],
    ["is used up", { total_limit: 5 }, { uses: 5 }, "limit_reached", "used up"],
    ["has an empty cart", {}, { pieces_paise: 0, matching_pieces: 0 }, "empty_cart", "Add a piece"],
    ["is for a first order", { first_order_only: true }, {}, null, ""],
    [
      "isn't a first order",
      { first_order_only: true },
      { ordered_before: true },
      "first_order_only",
      "first order",
    ],
    ["can be used again", { per_customer_limit: 2 }, { own_uses: 1 }, null, ""],
    [
      "was used by them",
      { per_customer_limit: 1 },
      { own_uses: 1 },
      "already_used",
      "already used this coupon",
    ],
    ["needs online payment", { online_only: true }, { payment: "online" }, null, ""],
    ["doesn't know the payment yet", { online_only: true }, {}, null, ""],
    ["is paid in cash", { online_only: true }, { payment: "cod" }, "online_only", "pay online"],
    [
      "is for other pieces",
      { category_ids: ["a", "b"], category_names: ["Bangles", "Earrings"] },
      { matching_pieces: 0 },
      "wrong_items",
      "only for: Bangles, Earrings.",
    ],
    ["reaches the minimum exactly", { min_order_paise: 80_000 }, {}, null, ""],
    [
      "is a paisa below the minimum",
      { min_order_paise: 80_001 },
      {},
      "below_minimum",
      "Add pieces for ₹0.01 more",
    ],
    [
      "needs more pieces",
      { kind: "buy_get", buy_quantity: 2, get_quantity: 1 },
      {},
      "more_pieces",
      "Buy 2, get 1 free: add 1 piece more.",
    ],
    [
      "has enough pieces",
      { kind: "buy_get", buy_quantity: 2, get_quantity: 1 },
      { matching_pieces: 3 },
      null,
      "",
    ],
    [
      "has free delivery already",
      { kind: "free_shipping" },
      { delivery_is_free: true },
      "no_effect",
      "already free",
    ],
  ])("%s", (_name, coupon, facts, code, text) => {
    const found = problem(coupon, facts)
    expect(found?.code ?? null).toBe(code)
    expect(found?.text ?? "").toContain(text)
  })

  it("says how much is missing", () => {
    expect(problem({ min_order_paise: 100_000 })).toEqual({
      code: "below_minimum",
      text: "Add pieces for ₹200 more to use this coupon (from ₹1,000).",
      missing_paise: 20_000,
    })
  })

  it("says about an unknown code exactly what it says about one that is off", () => {
    expect(couponProblem(null, cart)).toEqual(problem({ active: false }))
  })

  it("lists only what a customer can still reach", () => {
    expect(withinReach(null)).toBe(true)
    expect(withinReach(problem({ min_order_paise: 100_000 }))).toBe(true)
    expect(withinReach(problem({ first_order_only: true }, { ordered_before: true }))).toBe(false)
  })
})

describe("what customers read", () => {
  it.each<[Partial<Coupon>, string]>([
    [{}, "10% off"],
    [{ value_bp: 1250 }, "12.5% off"],
    [{ kind: "flat", value_paise: 20_000 }, "₹200 off"],
    [{ kind: "free_shipping" }, "Free delivery"],
    [{ kind: "buy_get", buy_quantity: 2, get_quantity: 1 }, "Buy 2, get 1 free"],
  ])("%j is %s", (coupon, label) => {
    expect(couponLabel({ ...base, ...coupon })).toBe(label)
  })

  it("names every condition, and an end only when there is one (OF-03)", () => {
    expect(showCoupon(base)).toEqual({
      code: "TEN",
      title: "10% off everything",
      label: "10% off",
      conditions: [],
    })
    const ends_at = new Date("2026-12-31T18:29:00Z")
    const full: Coupon = {
      ...base,
      ends_at,
      min_order_paise: 100_000,
      category_names: ["Bangles"],
      first_order_only: true,
      online_only: true,
      per_customer_limit: 1,
      total_limit: 100,
    }
    expect(couponConditions(full)).toEqual([
      "On orders from ₹1,000",
      "Only for: Bangles",
      "First order only",
      "Only when you pay online",
      "Once per customer",
      "While uses are left",
      "Until 31 Dec 2026, 23:59 IST",
    ])
    expect(showCoupon(full).ends_at).toBe(ends_at)
    expect(couponConditions({ ...base, per_customer_limit: 3 })).toEqual(["3 times per customer"])
    expect(couponConditions({ ...base, kind: "free_shipping" })).toEqual(["For standard delivery"])
    expect(couponConditions({ ...base, kind: "buy_get" })).toEqual([
      "The cheapest pieces are free, once per order",
    ])
  })
})

describe("saving for paying online (CO-13, decision 11)", () => {
  const flat = {
    saving: { type: "flat" as const, value_paise: 5_000 },
    online_payment_enabled: true,
  }
  const percent = {
    saving: { type: "percent" as const, value_bp: 500, cap_paise: 10_000 },
    online_payment_enabled: true,
  }
  it.each([
    [flat, 80_000, 5_000],
    [flat, 5_100, 5_000],
    // ₹1 is always left: an order of ₹0 can't be paid online
    [flat, 5_000, 4_900],
    [flat, 100, 0],
    [flat, 0, 0],
    [percent, 80_000, 4_000],
    [percent, 200_000, 10_000],
    [percent, 200_020, 10_000],
    [percent, 33_330, 1_667],
    [{ ...flat, online_payment_enabled: false }, 80_000, 0],
  ])("%j on %d is %d", (rules, amount, saving) => {
    expect(onlineSaving(amount, rules)).toBe(saving)
  })

  it("is announced with its amount, or in general", () => {
    expect(onlineSavingText(flat)).toBe("Save ₹50 when you pay online")
    expect(onlineSavingText(percent)).toBe("Save 5% (up to ₹100) when you pay online")
    expect(onlineSavingText(percent, 4_000)).toBe("Save ₹40 when you pay online")
    expect(onlineSavingText(flat, 0)).toBeNull()
    expect(onlineSavingText({ ...flat, online_payment_enabled: false })).toBeNull()
    expect(onlineSavingText({ ...flat, saving: { type: "flat", value_paise: 0 } })).toBeNull()
  })
})

describe("discountIsRight (T33, ADR 0032)", () => {
  const line = (gross: number, discount = 0, quantity = 1, fits = true): DiscountedLine => ({
    gross_paise: gross,
    discount_paise: discount,
    quantity,
    fits,
  })
  const ten = { ...base, value_bp: 1000 }
  const flat = { ...base, kind: "flat", value_bp: 0, value_paise: 20_000 } as const
  const free = { ...base, kind: "buy_get", value_bp: 0, buy_quantity: 2, get_quantity: 1 } as const
  const delivery = { ...base, kind: "free_shipping", value_bp: 0 } as const

  it.each<[string, Coupon | null, DiscountedLine[], boolean]>([
    ["no coupon, no discount", null, [line(150_000)], true],
    ["no coupon, but a discount", null, [line(150_000, 1)], false],
    ["an empty cart", ten, [], true],
    ["10%", ten, [line(150_000, 15_000)], true],
    // The fault that this is for: one piece, still with the discount of ten
    ["the discount of the pieces before", ten, [line(150_000, 150_000)], false],
    ["the discount hasn't arrived yet", ten, [line(150_000, 0)], false],
    ["a paisa of rounding", ten, [line(33_333, 3_334)], true],
    ["two paise", ten, [line(33_333, 3_335)], false],
    ["on the wrong piece", ten, [line(100_000, 0), line(100_000, 20_000)], false],
    ["a piece it isn't for", ten, [line(100_000, 10_000), line(50_000, 0, 1, false)], true],
    ["a discount there", ten, [line(100_000, 10_000), line(50_000, 5_000, 1, false)], false],
    ["₹200, shared", flat, [line(100_000, 5_000), line(300_000, 15_000)], true],
    ["₹200, shared the wrong way", flat, [line(100_000, 15_000), line(300_000, 5_000)], false],
    ["₹200 on pieces for ₹150", flat, [line(15_000, 15_000), line(90_000, 0, 1, false)], true],
    ["buy 2, get 1: the cheapest", free, [line(100_000), line(60_000, 20_000, 3)], true],
    ["buy 2, get 1: a dearer one", free, [line(100_000, 100_000), line(60_000, 0, 3)], false],
    ["buy 2, get 1, but only 2 pieces", free, [line(60_000, 30_000, 2)], false],
    ["buy 2, get 1, same price", free, [line(40_000, 0, 2), line(20_000, 20_000)], true],
    ["free delivery is no discount on pieces", delivery, [line(100_000)], true],
    ["free delivery with the discount before", delivery, [line(100_000, 10_000)], false],
  ])("%s", (_name, coupon, lines, right) => {
    expect(discountIsRight(coupon, lines)).toBe(right)
  })
})
