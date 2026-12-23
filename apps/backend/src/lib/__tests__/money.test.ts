import { BigNumber } from "@medusajs/framework/utils"
import fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  MAX_PAISE,
  MoneyError,
  assertPaise,
  formatINR,
  fromMedusaAmount,
  fromPaise,
  gstFromInclusive,
  halves,
  percentOf,
  roundMedusaAmount,
  roundTogether,
  shareOut,
  splitInclusive,
  toMedusaAmount,
  toPaise,
} from "../money"

describe("assertPaise", () => {
  it("accepts whole numbers of paise, zero and negatives", () => {
    expect(assertPaise(0)).toBe(0)
    expect(assertPaise(1)).toBe(1)
    expect(assertPaise(-250)).toBe(-250)
    expect(assertPaise(MAX_PAISE)).toBe(MAX_PAISE)
  })
  it.each([0.5, 1.1, Number.NaN, Infinity, -Infinity, MAX_PAISE + 1])("rejects %s", (value) => {
    expect(() => assertPaise(value)).toThrow(MoneyError)
  })
  it("turns -0 into 0", () => {
    expect(Object.is(assertPaise(-0), 0)).toBe(true)
  })
})

describe("toPaise", () => {
  it.each([
    ["0", 0],
    ["0.01", 1],
    ["1", 100],
    ["1.5", 150],
    ["1.50", 150],
    ["1249.99", 124999],
    ["124999", 12499900],
    ["-12.34", -1234],
    ["+5", 500],
    [".5", 50],
    ["  7.25 ", 725],
    ["90071992547409.91", 9007199254740991],
  ] as const)("string %s rupees → %i paise", (input, expected) => {
    expect(toPaise(input)).toBe(expected)
  })

  it.each([
    [0, 0],
    [1, 100],
    [0.1, 10],
    [19.99, 1999],
    [1249.99, 124999],
    [-0.05, -5],
  ])("number %s rupees → %i paise, with no float error", (input, expected) => {
    expect(toPaise(input)).toBe(expected)
  })

  it("does not suffer from 0.1 + 0.2 style errors (fails loudly instead)", () => {
    // 0.1 + 0.2 is 0.30000000000000004 in JavaScript: more than 2 decimals, so it is refused
    expect(() => toPaise(0.1 + 0.2)).toThrow(MoneyError)
  })

  it.each([
    "",
    " ",
    "abc",
    "1.234",
    "1,000",
    "1e3",
    "₹100",
    "1.",
    "--1",
    "0x10",
    "90071992547409.92",
  ])("refuses %j", (input) => {
    expect(() => toPaise(input)).toThrow(MoneyError)
  })

  it.each([Number.NaN, Infinity, 1e21, 1.005])("refuses the number %s", (input) => {
    expect(() => toPaise(input)).toThrow(MoneyError)
  })
})

describe("fromPaise", () => {
  it.each([
    [0, "0.00"],
    [1, "0.01"],
    [10, "0.10"],
    [100, "1.00"],
    [124999, "1249.99"],
    [-5, "-0.05"],
    [-12345, "-123.45"],
    [MAX_PAISE, "90071992547409.91"],
  ])("%i paise → %s rupees", (input, expected) => {
    expect(fromPaise(input)).toBe(expected)
  })
  it("round-trips with toPaise", () => {
    for (const paise of [0, 1, 99, 100, 101, 999999, -1, -100001, MAX_PAISE, -MAX_PAISE]) {
      expect(toPaise(fromPaise(paise))).toBe(paise)
    }
  })
  it("refuses fractions of a paisa", () => {
    expect(() => fromPaise(1.5)).toThrow(MoneyError)
  })
})

describe("formatINR", () => {
  it.each([
    [0, "₹0"],
    [1, "₹0.01"],
    [100, "₹1"],
    [99900, "₹999"],
    [100000, "₹1,000"],
    [12499900, "₹1,24,999"],
    [12499950, "₹1,24,999.50"],
    [1000000000, "₹1,00,00,000"],
    [123456789012, "₹1,23,45,67,890.12"],
    [-50000, "-₹500"],
    [-1, "-₹0.01"],
  ])("%i paise → %s", (input, expected) => {
    expect(formatINR(input)).toBe(expected)
  })
  it("can always show paise", () => {
    expect(formatINR(12499900, { alwaysShowPaise: true })).toBe("₹1,24,999.00")
    expect(formatINR(0, { alwaysShowPaise: true })).toBe("₹0.00")
  })
  it("refuses fractions of a paisa", () => {
    expect(() => formatINR(0.5)).toThrow(MoneyError)
  })
})

describe("gstFromInclusive (tax = round(price × rate ÷ (100 + rate)), half away from zero)", () => {
  it.each([
    // [price paise, rate %, tax paise]
    [10300, 3, 300], // ₹103 at 3%: exactly ₹3
    [100000, 3, 2913], // ₹1,000 at 3%: 2912.62 → 2913
    [124999, 3, 3641], // ₹1,249.99: 3640.75 → 3641
    [0, 3, 0],
    [1, 3, 0], // 0.029 → 0
    [17, 3, 0], // 0.495 → 0 (below half)
    [34, 3, 1], // 0.990 → 1
    [10000, 0, 0],
    [11800, 18, 1800],
    [10500, 5, 500],
    [10025, 0.25, 25],
    [-100000, 3, -2913], // credit note mirrors the invoice line
  ])("%i paise at %s%% → %i paise", (price, rate, tax) => {
    expect(gstFromInclusive(price, rate)).toBe(tax)
  })

  it("rounds an exact half away from zero", () => {
    // At a 100% rate the tax is exactly half the price, so an odd price gives an exact half:
    // 1 → 0.5 → 1, 3 → 1.5 → 2, -3 → -1.5 → -2
    expect(gstFromInclusive(1, 100)).toBe(1)
    expect(gstFromInclusive(3, 100)).toBe(2)
    expect(gstFromInclusive(-3, 100)).toBe(-2)
    expect(gstFromInclusive(2, 100)).toBe(1)
  })

  it("is exact for very large prices (no float error)", () => {
    // 9007199254740991 × 3 / 103 = 262345609361388.0873… → 262345609361388
    expect(gstFromInclusive(MAX_PAISE, 3)).toBe(262345609361388)
  })

  it.each([-1, 101, Number.NaN, 3.333, Infinity])("refuses the rate %s", (rate) => {
    expect(() => gstFromInclusive(10000, rate)).toThrow(MoneyError)
  })
  it("refuses fractions of a paisa", () => {
    expect(() => gstFromInclusive(100.5, 3)).toThrow(MoneyError)
  })
})

describe("splitInclusive", () => {
  it("splits a price into taxable value and tax that add up exactly", () => {
    expect(splitInclusive(100000, 3)).toEqual({ taxable: 97087, tax: 2913, total: 100000 })
    for (const price of [0, 1, 17, 34, 99, 12345, 124999, 9999999]) {
      const { taxable, tax, total } = splitInclusive(price, 3)
      expect(taxable + tax).toBe(total)
      expect(total).toBe(price)
    }
  })
})

describe("Medusa amount converters (Medusa 2.25 stores rupees as decimals)", () => {
  it("reads plain numbers and strings", () => {
    expect(fromMedusaAmount(1249.99)).toBe(124999)
    expect(fromMedusaAmount(0)).toBe(0)
    expect(fromMedusaAmount("1249.99")).toBe(124999)
    expect(fromMedusaAmount("1249.9900000000000000")).toBe(124999)
  })
  it("reads Medusa's raw value objects", () => {
    expect(fromMedusaAmount({ value: "1249.9900000000000000", precision: 20 })).toBe(124999)
    expect(fromMedusaAmount({ value: "-5" })).toBe(-500)
  })
  it("reads Medusa BigNumber instances through their exact raw value", () => {
    expect(fromMedusaAmount(new BigNumber(1249.99))).toBe(124999)
    expect(fromMedusaAmount(new BigNumber("1249.99"))).toBe(124999)
    expect(fromMedusaAmount(new BigNumber({ value: "100.10", precision: 20 }))).toBe(10010)
  })
  it("refuses amounts that are not a whole number of paise", () => {
    expect(() => fromMedusaAmount("1249.995")).toThrow(MoneyError)
    expect(() => fromMedusaAmount(new BigNumber("0.001"))).toThrow(MoneyError)
    expect(() => fromMedusaAmount({ value: "abc" })).toThrow(MoneyError)
    expect(() => fromMedusaAmount({} as never)).toThrow(MoneyError)
    expect(() => fromMedusaAmount(null as never)).toThrow(MoneyError)
  })
  it("reads a BigNumber whose raw value is missing through its numeric value", () => {
    const fake = { numeric: 12.5, raw: undefined }
    expect(fromMedusaAmount(fake)).toBe(1250)
  })
  it("writes amounts as exact decimal strings Medusa accepts", () => {
    expect(toMedusaAmount(124999)).toBe("1249.99")
    expect(new BigNumber(toMedusaAmount(124999)).raw?.value).toBe("1249.9900000000000000")
    expect(fromMedusaAmount(new BigNumber(toMedusaAmount(MAX_PAISE)))).toBe(MAX_PAISE)
  })
})

describe("halves (CGST and SGST)", () => {
  it.each([
    [0, 0, 0],
    [1, 1, 0],
    [2, 1, 1],
    [2913, 1457, 1456],
    [-1, -1, 0],
    [-2913, -1457, -1456],
    [MAX_PAISE, 4503599627370496, 4503599627370495],
  ])("%d is %d and %d", (amount, first, second) => {
    expect(halves(amount)).toEqual([first, second])
  })

  it("refuses a part of a paisa", () => {
    expect(() => halves(0.5)).toThrow(MoneyError)
  })
})

describe("roundMedusaAmount (percentage discounts)", () => {
  it.each([
    ["149.985", 14999],
    ["149.984999", 14998],
    ["149.99", 14999],
    ["149.9", 14990],
    ["149", 14900],
    ["0", 0],
    [".005", 1],
    ["0.0049", 0],
    ["99.995", 10000],
    ["-0.005", -1],
    ["-1.234", -123],
  ])("%s is %d paise", (rupees, paise) => {
    expect(roundMedusaAmount(rupees)).toBe(paise)
  })

  it.each(["", "abc", "1,000", "1e3"])("refuses %j", (wrong) => {
    expect(() => roundMedusaAmount(wrong)).toThrow(MoneyError)
  })
})

describe("roundTogether (one discount over several lines)", () => {
  const third = "33.333333333333333333"
  it.each([
    [
      [third, third, third],
      [3334, 3333, 3333],
    ],
    [["0.005"], [1]],
    [["0.004"], [0]],
    // Each alone would round up: together they are ₹0.01
    [
      ["0.005", "0.005"],
      [1, 0],
    ],
    [
      ["0.006", "0.007", "0.007"],
      [0, 1, 1],
    ],
    [
      ["10", "0", "2.5"],
      [1000, 0, 250],
    ],
    [
      ["0.002", "0.007", "0.004"],
      [0, 1, 0],
    ],
    [
      ["0.007", "0.004", "0.002"],
      [1, 0, 0],
    ],
    [[], []],
  ])("%j is %j", (parts, paise) => {
    expect(roundTogether(parts)).toEqual(paise)
  })

  it.each(["", "abc", "-1", "1e3", ".5"])("refuses %j", (wrong) => {
    expect(() => roundTogether([wrong])).toThrow(MoneyError)
  })
})

describe("shareOut", () => {
  it.each([
    [5_000, [80_000, 20_000], [4_000, 1_000]],
    [100, [1, 1, 1].map((n) => n * 1_000), [34, 33, 33]],
    [3, [1, 1, 1], [1, 1, 1]],
    [1, [10, 0, 30], [0, 0, 1]],
    [0, [0, 0], [0, 0]],
    [0, [], []],
  ])("%d over %j is %j", (amount, prices, shares) => {
    expect(shareOut(amount, prices)).toEqual(shares)
  })

  it.each([
    [-1, [5]],
    [6, [5]],
    [1, []],
    [1, [-1, 5]],
    [0.5, [5]],
  ])("refuses %d over %j", (amount, prices) => {
    expect(() => shareOut(amount, prices)).toThrow(MoneyError)
  })

  it("always adds up, whatever the prices", () => {
    const prices = fc.array(fc.nat({ max: 50_000_00 }), { minLength: 1, maxLength: 20 })
    fc.assert(
      fc.property(prices, fc.nat({ max: 10_000 }), (list, part) => {
        const amount = Math.floor((list.reduce((a, b) => a + b, 0) * part) / 10_000)
        const shares = shareOut(amount, list)
        expect(shares.reduce((a, b) => a + b, 0)).toBe(amount)
        shares.forEach((share, i) => {
          expect(share).toBeGreaterThanOrEqual(0)
          expect(share).toBeLessThanOrEqual(list[i] as number)
        })
      }),
    )
  })
})

describe("percentOf", () => {
  it.each([
    [10_000, 500, 500],
    [99_900, 1_000, 9_990],
    [5, 1_000, 1],
    [4, 1_000, 0],
    [0, 500, 0],
    [MAX_PAISE, 10_000, MAX_PAISE],
  ])("%d at %d is %d", (amount, bp, paise) => {
    expect(percentOf(amount, bp)).toBe(paise)
  })

  it.each([
    [-1, 500],
    [100, -1],
    [100, 0.5],
    [0.5, 100],
  ])("refuses %d at %d", (amount, bp) => {
    expect(() => percentOf(amount, bp)).toThrow(MoneyError)
  })
})
