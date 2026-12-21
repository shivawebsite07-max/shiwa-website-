import { describe, expect, it } from "vitest"

import { lowestPriceInPrevious30Days, priceTimeline, type HistoryRow } from "../prior-price"

const day = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 86_400_000)
const base = (price: number, from: number, to?: number): HistoryRow => ({
  price_paise: price,
  price_type: "base",
  price_list_id: null,
  valid_from: day(from),
  valid_to: to === undefined ? null : day(to),
})
const sale = (price: number, from: number, to?: number, list = "diwali"): HistoryRow => ({
  ...base(price, from, to),
  price_type: "sale",
  price_list_id: list,
})
const prior = (rows: HistoryRow[], at: number) => lowestPriceInPrevious30Days(rows, day(at))

describe("lowestPriceInPrevious30Days", () => {
  it("the owner's example: ₹2,499 normally, ₹1,999 in the sale since 5 January", () => {
    const rows = [base(249_900, -100), sale(199_900, 4)]
    // On the first day, after a week and after 6 weeks of the same sale
    for (const at of [4, 11, 46]) expect(prior(rows, at)).toBe(249_900)
  })

  it("an earlier sale within the 30 days before counts, an older one doesn't", () => {
    const rows = (gap: number) => [
      base(249_900, -200),
      sale(179_900, 0, 5, "old"),
      sale(199_900, 5 + gap),
    ]
    expect(prior(rows(29), 35)).toBe(179_900)
    expect(prior(rows(31), 37)).toBe(249_900)
  })

  it("a deeper cut halfway through the same sale doesn't restart the 30 days", () => {
    const rows = [base(249_900, -100), sale(199_900, 0, 10), sale(179_900, 10)]
    expect(prior(rows, 40)).toBe(249_900)
  })

  it("a price raised inside the same sale is compared with the cheaper days before it", () => {
    const rows = [base(249_900, -100), sale(149_900, 0, 10), sale(199_900, 10)]
    expect(prior(rows, 12)).toBe(149_900)
  })

  it("a lowered normal price shows the old one for 30 days; after that it is simply the price", () => {
    const rows = [base(249_900, -100, 0), base(199_900, 0)]
    expect(prior(rows, 1)).toBe(249_900)
    expect(prior(rows, 29)).toBe(249_900)
    expect(prior(rows, 30)).toBe(199_900)
  })

  it("a normal price raised after a short dip shows the dip", () => {
    expect(prior([base(199_900, -5, 0), base(249_900, 0)], 1)).toBe(199_900)
  })

  it("after a sale ends, the sale's price is the lowest of the days before", () => {
    expect(prior([base(249_900, -100), sale(199_900, 0, 10)], 11)).toBe(199_900)
  })

  it("a new product has no earlier price to show, so its own price is returned", () => {
    expect(prior([base(249_900, 0)], 0)).toBe(249_900)
    expect(prior([sale(199_900, 0)], 3)).toBe(199_900)
  })

  it("there is no prior price while a product has no price", () => {
    expect(prior([], 0)).toBeNull()
    expect(prior([base(249_900, 0, 5)], 6)).toBeNull()
  })
})

describe("priceTimeline", () => {
  it("joins neighbouring rows with the same price and skips empty ones", () => {
    const rows = [base(100, 0, 5), base(100, 5, 5), base(100, 5, 9), sale(80, 3, 4)]
    expect(priceTimeline(rows).map((s) => [s.price, s.from, s.to])).toEqual([
      [100, day(0).getTime(), day(3).getTime()],
      [80, day(3).getTime(), day(4).getTime()],
      [100, day(4).getTime(), day(9).getTime()],
    ])
  })
})
