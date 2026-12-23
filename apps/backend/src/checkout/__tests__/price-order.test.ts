import fc from "fast-check"
import { describe, expect, it, vi } from "vitest"

import { SETTINGS } from "../../settings"
import * as gst from "../../tax/gst"
import { priceOrder, type OrderFacts, type PricedPiece } from "../price-order"

const piece = (id: string, rupees: number, more: Partial<PricedPiece> = {}): PricedPiece => ({
  id,
  unit_price_paise: rupees * 100,
  quantity: 1,
  coupon_paise: 0,
  hsn_sac: "7117",
  gst_rate_bp: 300,
  ...more,
})
const order = (pieces: PricedPiece[], more: Partial<OrderFacts> = {}): OrderFacts => ({
  pieces,
  payment: null,
  saving: { saving: { type: "flat", value_paise: 5_000 }, online_payment_enabled: true },
  delivery_fee_paise: 0,
  gift_wrap_paise: 0,
  cod_fee_paise: 4_900,
  charges: SETTINGS.tax.parse({}),
  place_of_supply: "07",
  ...more,
})

describe("the three examples in docs/pricing.md", () => {
  it("1: two kinds of pieces, a 10% coupon, paid online, Delhi", () => {
    const total = priceOrder(
      order(
        [
          piece("necklace", 1_500, { coupon_paise: 15_000 }),
          piece("bangles", 650, { quantity: 2, coupon_paise: 13_000 }),
        ],
        { payment: "online" },
      ),
    )
    expect(total).toMatchObject({
      subtotal_paise: 280_000,
      discount_total_paise: 28_000,
      prepaid_saving_paise: 5_000,
      shipping_paise: 0,
      cod_fee_paise: 0,
      grand_total_paise: 247_000,
    })
    expect(total.lines.map((l) => [l.saving_paise, l.to_pay_paise])).toEqual([
      [2_679, 132_321],
      [2_321, 114_679],
    ])
    expect(total.gst.totals).toMatchObject({
      tax_paise: 3_854 + 3_340,
      cgst_paise: 1_927 + 1_670,
      sgst_paise: 1_927 + 1_670,
      igst_paise: 0,
    })
  })

  it("2: a small order, cash on delivery, Mumbai", () => {
    const total = priceOrder(
      order([piece("earrings", 499)], {
        payment: "cod",
        delivery_fee_paise: 7_900,
        place_of_supply: "27",
      }),
    )
    expect(total).toMatchObject({
      subtotal_paise: 49_900,
      prepaid_saving_paise: 0,
      shipping_paise: 7_900,
      cod_fee_paise: 4_900,
      grand_total_paise: 62_700,
    })
    expect(total.gst.lines.map(({ tax_paise }) => tax_paise)).toEqual([1_453, 230, 143])
    expect(total.gst.totals).toMatchObject({ tax_paise: 1_826, igst_paise: 1_826, cgst_paise: 0 })
  })

  it("3: a ₹200 coupon for necklaces only, a purse with 18% GST, gift wrap, Jaipur", () => {
    const total = priceOrder(
      order(
        [
          piece("necklace", 899, { coupon_paise: 20_000 }),
          piece("purse", 400, { gst_rate_bp: 1_800, hsn_sac: "4202" }),
        ],
        { payment: "online", gift_wrap_paise: 4_900, place_of_supply: "08" },
      ),
    )
    expect(total).toMatchObject({
      subtotal_paise: 129_900,
      discount_total_paise: 20_000,
      prepaid_saving_paise: 5_000,
      gift_wrap_paise: 4_900,
      grand_total_paise: 109_800,
    })
    expect(total.lines.map((l) => [l.saving_paise, l.to_pay_paise])).toEqual([
      [3_180, 66_720],
      [1_820, 38_180],
    ])
    expect(total.gst.lines.map(({ tax_paise }) => tax_paise)).toEqual([1_943, 5_824, 143])
  })
})

describe("the formula", () => {
  const paise = (max: number) => fc.nat({ max })
  const pieces = fc
    .array(
      fc.record({
        unit: fc.integer({ min: 1, max: 5_00_000_00 }),
        quantity: fc.integer({ min: 1, max: 20 }),
        /** Ten-thousandths of the line that the coupon takes off */
        off: paise(9_000),
        gst_rate_bp: fc.constantFrom(0, 25, 300, 500, 1_200, 1_800),
      }),
      { maxLength: 12 },
    )
    .map((list) =>
      list.map(({ unit, off, ...line }, i): PricedPiece => ({
        ...line,
        id: `line_${i}`,
        hsn_sac: "7117",
        unit_price_paise: unit,
        coupon_paise: Math.floor((unit * line.quantity * off) / 10_000),
      })),
    )
  const saving = fc.record({
    online_payment_enabled: fc.boolean(),
    saving: fc.oneof(
      fc.record({ type: fc.constant("flat" as const), value_paise: paise(10_000_00) }),
      fc.record({
        type: fc.constant("percent" as const),
        value_bp: fc.integer({ min: 1, max: 5_000 }),
        cap_paise: fc.integer({ min: 1, max: 10_000_00 }),
      }),
    ),
  })
  const facts: fc.Arbitrary<OrderFacts> = fc.record({
    pieces,
    payment: fc.constantFrom("cod" as const, "online" as const, null),
    saving,
    delivery_fee_paise: paise(10_000_00),
    gift_wrap_paise: paise(10_000_00),
    cod_fee_paise: paise(10_000_00),
    charges: fc.constant(SETTINGS.tax.parse({})),
    place_of_supply: fc.constantFrom("07", "27", null),
  })
  const always = (check: (facts: OrderFacts, total: ReturnType<typeof priceOrder>) => void) =>
    fc.assert(
      fc.property(facts, (one) => check(one, priceOrder(one))),
      { numRuns: 2_000 },
    )
  const add = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0)

  it("the total is the sum of its parts, and of its lines", () => {
    always((_, t) => {
      expect(t.grand_total_paise).toBe(
        t.subtotal_paise -
          t.discount_total_paise -
          t.prepaid_saving_paise +
          t.shipping_paise +
          t.gift_wrap_paise +
          t.cod_fee_paise,
      )
      const charges = t.shipping_paise + t.gift_wrap_paise + t.cod_fee_paise
      expect(t.grand_total_paise).toBe(add(t.lines.map((l) => l.to_pay_paise)) + charges)
      expect(t.prepaid_saving_paise).toBe(add(t.lines.map((l) => l.saving_paise)))
    })
  })

  it("the tax of the lines adds up, as CGST + SGST or as IGST, and is inside the total", () => {
    always(({ place_of_supply }, { gst: { lines, totals }, grand_total_paise }) => {
      expect(totals.tax_paise).toBe(add(lines.map((l) => l.tax_paise)))
      expect(totals.taxable_paise + totals.tax_paise).toBe(grand_total_paise)
      const split = totals.cgst_paise + totals.sgst_paise + totals.igst_paise
      expect(split).toBe(place_of_supply ? totals.tax_paise : 0)
      expect(place_of_supply === "27" ? totals.cgst_paise : totals.igst_paise).toBe(0)
    })
  })

  it("nothing is negative or a part of a paisa, and discounts never exceed the pieces", () => {
    always((_, { lines, gst: { lines: taxed, totals }, ...sums }) => {
      const amounts = [...lines, ...taxed, totals, sums].flatMap((group) =>
        Object.entries(group).flatMap(([name, value]) =>
          name.endsWith("_paise") ? [value as number] : [],
        ),
      )
      expect(amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0)).toBe(true)
      expect(sums.discount_total_paise + sums.prepaid_saving_paise).toBeLessThanOrEqual(
        sums.subtotal_paise,
      )
    })
  })

  it("the COD fee is only for cash, the saving only for online payment, and an empty cart is free", () => {
    always(({ payment, saving, pieces, cod_fee_paise }, t) => {
      expect(t.cod_fee_paise).toBe(payment === "cod" && pieces.length ? cod_fee_paise : 0)
      if (payment !== "online" || !saving.online_payment_enabled) {
        expect(t.prepaid_saving_paise).toBe(0)
      }
      if (pieces.length === 0) expect(t.grand_total_paise).toBe(0)
    })
  })

  it("charges nobody if the two ways of adding up ever differ", () => {
    const real = gst.gstBreakdown
    vi.spyOn(gst, "gstBreakdown").mockImplementationOnce((lines, state) => {
      const right = real(lines, state)
      return { ...right, totals: { ...right.totals, total_paise: right.totals.total_paise + 1 } }
    })
    expect(() => priceOrder(order([piece("a", 100)]))).toThrow("differs from its lines")
  })
})
