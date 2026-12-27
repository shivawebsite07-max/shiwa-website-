import { expect, it } from "vitest"

import { monthBefore } from "../../invoicing/exports"
import { csvFile, csvText } from "../csv"

it("AD-05: no text of a customer or product can become a formula or break a line", () => {
  for (const [text, safe] of [
    ["Kundan set", "Kundan set"],
    ["=1+1", "'=1+1"],
    ["-5", "'-5"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ['Set, "red"\nnew', '"Set, ""red""\nnew"'],
    ["=A1,B1", `"'=A1,B1"`],
    [null, ""],
  ] as const) {
    expect(csvText(text)).toBe(safe)
  }
  expect(csvFile(["a,b", "1,2"])).toBe("\uFEFFa,b\r\n1,2\r\n")
})

it("AD-05: the month before, in India", () => {
  expect(monthBefore(new Date("2027-01-01T10:00:00Z"))).toBe("2026-12")
  // Still 31 December in London, already January in Delhi
  expect(monthBefore(new Date("2026-12-31T18:29:00Z"))).toBe("2026-11")
  expect(monthBefore(new Date("2026-12-31T18:31:00Z"))).toBe("2026-12")
  expect(monthBefore(new Date("2026-03-30T10:00:00Z"))).toBe("2026-02")
})
