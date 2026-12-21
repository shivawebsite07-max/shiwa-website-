import { describe, expect, it } from "vitest"

import {
  cleanTerms,
  expandQuery,
  isLoggable,
  normaliseText,
  queryWords,
  synonymsFor,
} from "../search-text"

const GROUPS = [
  ["maang tikka", "tikka", "teeka"],
  ["kada", "kade", "kde"],
  ["american diamond", "ad", "cz"],
]

describe("search text", () => {
  it("compares words without case, accents or signs, and keeps Hindi", () => {
    expect(normaliseText("  Jhumkā — SET! ")).toBe("jhumka set")
    expect(normaliseText("कंगन, 2 pieces")).toBe("कंगन 2 pieces")
  })

  it("limits a search to 12 words of 40 letters, whatever is typed", () => {
    expect(queryWords("a ".repeat(500))).toHaveLength(12)
    expect(queryWords("x".repeat(500))).toEqual(["x".repeat(40)])
    expect(queryWords("' OR 1=1; drop table product; -- :* & | !")).toEqual([
      "or",
      "1",
      "1",
      "drop",
      "table",
      "product",
    ])
  })

  it("widens the longest known phrase first and leaves other words alone", () => {
    expect(expandQuery(queryWords("maang tikka red"), GROUPS)).toEqual([
      { typed: "maang tikka", anyOf: ["maang tikka", "tikka", "teeka"] },
      { typed: "red", anyOf: ["red"] },
    ])
  })

  it("treats a plural like its singular", () => {
    expect(expandQuery(["kadas"], GROUPS)[0]?.anyOf).toEqual(["kadas", "kada", "kade", "kde"])
  })

  it("finds every synonym of a product's words", () => {
    expect(synonymsFor("Rajwadi Kadas AD / CZ", GROUPS)).toEqual([
      "kada",
      "kade",
      "kde",
      "american diamond",
      "ad",
      "cz",
    ])
    expect(synonymsFor("Shaded pearls", GROUPS)).toEqual([])
  })

  it("cleans a typed synonym group", () => {
    expect(cleanTerms([" Haar ", "haar", "", "Neck-less"])).toEqual(["haar", "neck less"])
  })

  it.each([
    ["kundan set under 1500", true],
    ["9810000000", false],
    ["98100 00000", false],
    ["asha@example.com", false],
    ["www.example.com", false],
  ])("may %s be logged: %s", (text, expected) => {
    expect(isLoggable(text)).toBe(expected)
  })
})
