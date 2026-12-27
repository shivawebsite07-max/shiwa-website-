/** Which days of Razorpay's payouts are read (Task 7.5; PRD §10; docs/adr/0038). */
import { describe, expect, it } from "vitest"

import { daysToRead } from "../settlements"

/** 04:10 in India on 5 January 2027 */
const NIGHT = new Date("2027-01-04T22:40:00Z")

describe("the days that are read", () => {
  it("are all that are over since the last time, and one day before", () => {
    expect(daysToRead("2027-01-03", NIGHT)).toEqual(["2027-01-02", "2027-01-03", "2027-01-04"])
    // The shop was off for some nights, over the end of the year
    expect(daysToRead("2026-12-30", NIGHT)).toEqual([
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
    ])
  })
  it("go back a week the first time, and hold yesterday even when the clock was wrong", () => {
    expect(daysToRead(null, NIGHT)[0]).toBe("2026-12-27")
    expect(daysToRead("2027-01-04", NIGHT)).toEqual(["2027-01-03", "2027-01-04"])
    expect(daysToRead("2027-03-01", NIGHT)).toEqual(["2027-01-04"])
  })
  it("a day begins at midnight in India", () => {
    expect(daysToRead("2027-01-04", new Date("2027-01-04T18:29:00Z")).at(-1)).toBe("2027-01-03")
    expect(daysToRead("2027-01-04", new Date("2027-01-04T18:31:00Z")).at(-1)).toBe("2027-01-04")
  })
})
