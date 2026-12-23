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
  ])("explains %j", (change, label) => {
    expect(() => typed(change)).toThrow(label)
  })
})
