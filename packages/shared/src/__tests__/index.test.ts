import { describe, expect, it } from "vitest"
import { DISPLAY_TIME_ZONE, STORE_COUNTRY, STORE_CURRENCY, resolveBackendUrl } from "../index"

describe("shared constants (decision 16, CLAUDE.md rule 12)", () => {
  it("sells in rupees, in India, shown in IST", () => {
    expect(STORE_CURRENCY).toBe("inr")
    expect(STORE_COUNTRY).toBe("in")
    expect(DISPLAY_TIME_ZONE).toBe("Asia/Kolkata")
    expect(typeof resolveBackendUrl).toBe("function")
  })
})
