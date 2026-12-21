import { describe, expect, it } from "vitest"
import { formatIstDate, formatIstDateTime } from "../time"

describe("IST display", () => {
  it("shows UTC times in IST (UTC+5:30) in the house style", () => {
    expect(formatIstDateTime(new Date("2026-12-23T08:35:00Z"))).toBe("23 Dec 2026, 14:05 IST")
    expect(formatIstDate(new Date("2026-12-23T08:35:00Z"))).toBe("23 Dec 2026")
  })

  it("moves to the next day after 18:30 UTC, with a 24-hour clock", () => {
    expect(formatIstDateTime(new Date("2026-12-31T18:45:00Z"))).toBe("1 Jan 2027, 00:15 IST")
  })
})
