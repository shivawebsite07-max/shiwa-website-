/** What goes back for pieces of an order (Task 7.2; PRD §11). */
import { describe, expect, it } from "vitest"

import { chargesOf, isWholeOrder, valueOfPieces } from "../amount"

/** Three rings for ₹1,000.00 together after coupon and saving, and a necklace */
const ORDER = {
  grand_total_paise: 100_000 + 49_901 + 7_900 + 5_000,
  shipping_paise: 7_900,
  gift_wrap_paise: 5_000,
  cod_fee_paise: 0,
  lines: [
    { order_line_id: "a", quantity: 3, to_pay_paise: 100_000 },
    { order_line_id: "b", quantity: 1, to_pay_paise: 49_901 },
  ],
}
const piece = (order_line_id: string, quantity = 1) => ({ order_line_id, quantity })

describe("valueOfPieces", () => {
  it("gives what was paid for the pieces, and one after the other exactly the whole line", () => {
    const one = valueOfPieces(ORDER, [piece("a")])
    const two = valueOfPieces(ORDER, [piece("a")], [piece("a")])
    const three = valueOfPieces(ORDER, [piece("a")], [piece("a"), piece("a")])
    expect(one + two + three).toBe(100_000)
    expect(Math.max(one, two, three) - Math.min(one, two, three)).toBeLessThanOrEqual(1)
    expect(valueOfPieces(ORDER, [piece("a", 3), piece("b")])).toBe(149_901)
    expect(valueOfPieces(ORDER, [piece("a", 2)], [piece("a")])).toBe(two + three)
  })

  it("all pieces and the charges are the whole order", () => {
    const all = [piece("a", 3), piece("b")]
    expect(valueOfPieces(ORDER, all) + chargesOf(ORDER)).toBe(ORDER.grand_total_paise)
    expect([isWholeOrder(ORDER, all), isWholeOrder(ORDER, [piece("a", 3)])]).toEqual([true, false])
  })

  it("refuses pieces that aren't in the order, too many of them, or the same one twice", () => {
    for (const [now, before] of [
      [[piece("x")], []],
      [[piece("a", 4)], []],
      [[piece("a", 0)], []],
      [[piece("a", 2), piece("a", 2)], []],
      [[piece("b")], [piece("b")]],
    ] as const) {
      expect(() => valueOfPieces(ORDER, now, before)).toThrow("aren't in the order")
    }
  })
})
