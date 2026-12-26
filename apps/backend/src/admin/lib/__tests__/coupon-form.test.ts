import { describe, expect, it } from "vitest"

import { newCouponSchema } from "../../../offers/coupons"
import { EMPTY, toCoupon, type CouponTexts } from "../coupon-form"

const typed = (change: Partial<CouponTexts>) =>
  toCoupon({ ...EMPTY, code: "diwali", title: "Diwali offer", percent: "10", ...change })

describe("the coupon form", () => {
  it("sends what the server accepts, for every kind", () => {
    const offers = [
      typed({}),
      typed({ kind: "flat", amount: "₹1,200.50", minimum: "2,000" }),
      typed({ kind: "free_shipping", categories: ["pcat_1"] }),
      typed({ kind: "buy_get", buy: " 3 ", get: "1" }),
    ].map((coupon) => newCouponSchema.parse(coupon))
    expect(offers.map(({ offer }) => offer)).toEqual([
      { kind: "percent", value_bp: 1000 },
      { kind: "flat", value_paise: 120_050 },
      { kind: "free_shipping" },
      { kind: "buy_get", buy_quantity: 3, get_quantity: 1 },
    ])
    expect(offers[0]).toMatchObject({ code: "DIWALI", per_customer_limit: 1, total_limit: null })
    expect(offers[1]?.min_order_paise).toBe(200_000)
    expect(offers[2]?.category_ids).toEqual([])
  })

  it("has the same limits as the server: what is just allowed here is allowed there", () => {
    for (const change of [
      { percent: "1" },
      { percent: "90" },
      { kind: "flat" as const, amount: "1" },
      { kind: "flat" as const, amount: "10,00,000", minimum: "10,00,000" },
      { kind: "buy_get" as const, buy: "20", get: "20" },
      { perCustomer: "999999", total: "999999" },
      { code: "ABC", title: "x".repeat(80) },
      { code: "A".repeat(20), title: "abc" },
    ]) {
      expect(newCouponSchema.safeParse(typed(change)).success, JSON.stringify(change)).toBe(true)
    }
  })

  it("reads times as times in India", () => {
    const { ends_at } = newCouponSchema.parse(typed({ ends: "2026-12-31T23:59" }))
    expect(new Date(ends_at as string).toISOString()).toBe("2026-12-31T18:29:00.000Z")
    expect(typed({}).starts_at).toBeNull()
  })

  it.each([
    [{ percent: "ten" }, "Percentage off"],
    [{ kind: "flat" as const, amount: "" }, "Amount off"],
    [{ perCustomer: "0" }, "Uses per customer"],
    [{ total: "1.5" }, "Uses in total"],
    [{ percent: "95" }, "Percentage off: from 1 to 90."],
    [{ percent: "0.5" }, "Percentage off: from 1 to 90."],
    [{ kind: "flat" as const, amount: "0.50" }, "Amount off: at least ₹1."],
    [{ kind: "flat" as const, amount: "2000000" }, "Amount off: at most ₹10,00,000."],
    [{ minimum: "1000001" }, "Minimum order: at most ₹10,00,000."],
    [{ kind: "buy_get" as const, buy: "21" }, "Pieces to buy: at most 20."],
    [{ code: "DIWALI 10" }, "Code: 3 to 20 letters and digits, without spaces."],
    [{ code: "AB" }, "Code: 3 to 20 letters and digits, without spaces."],
    [{ title: " x " }, "Name customers see: 3 to 80 letters."],
  ])("explains %j", (change, label) => {
    expect(() => typed(change)).toThrow(label)
  })
})
