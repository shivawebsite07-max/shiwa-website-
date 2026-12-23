import { describe, expect, it } from "vitest"

import { addWorkingDays, isWorkingDay, istClock, istDay, showDay, workingDayFrom } from "../dates"

const HOLIDAYS = ["01-26", "2026-12-25"]

describe("delivery days", () => {
  it("uses the Indian day and time, whatever the server's time zone", () => {
    // 23 Dec, 18:29:59 UTC is still the 23rd in India; one second later the 24th has begun
    expect(istDay(new Date("2026-12-23T18:29:59Z"))).toBe("2026-12-23")
    expect(istDay(new Date("2026-12-23T18:30:00Z"))).toBe("2026-12-24")
    expect(istClock(new Date("2026-12-23T07:29:59Z"))).toBe("12:59")
    expect(istClock(new Date("2026-12-23T07:30:00Z"))).toBe("13:00")
  })

  it.each([
    ["2026-12-23", true],
    ["2026-12-25", false], // on the list, this year only
    ["2027-12-25", true],
    ["2026-12-27", false], // Sunday
    ["2027-01-26", false], // every year
    ["2028-01-26", false],
  ])("%s is a working day: %s", (day, working) => {
    expect(isWorkingDay(day, HOLIDAYS)).toBe(working)
  })

  it.each([
    ["2026-12-23", 0, "2026-12-23"],
    ["2026-12-23", 1, "2026-12-24"],
    ["2026-12-23", 2, "2026-12-26"], // over the 25th
    ["2026-12-23", 3, "2026-12-28"], // and over Sunday the 27th
    ["2026-12-23", 7, "2027-01-01"],
    ["2026-12-27", 1, "2026-12-28"], // ordered on a Sunday
    ["2027-01-23", 1, "2027-01-25"],
    ["2027-01-25", 1, "2027-01-27"],
    ["2028-02-28", 1, "2028-02-29"],
  ])("%s plus %d working days is %s", (from, days, to) => {
    expect(addWorkingDays(from, days, HOLIDAYS)).toBe(to)
  })

  it("moves on from several days off in a row", () => {
    expect(workingDayFrom("2026-12-25", ["2026-12-25", "2026-12-26"])).toBe("2026-12-28")
  })

  it("writes a day the way customers read it", () => {
    expect(showDay("2025-12-23")).toBe("Tue, 23 Dec")
    expect(showDay("2027-01-03")).toBe("Sun, 3 Jan")
  })
})
