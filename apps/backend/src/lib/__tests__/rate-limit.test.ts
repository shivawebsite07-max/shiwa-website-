import { describe, expect, it } from "vitest"

import { RateLimiter } from "../rate-limit"

describe("RateLimiter", () => {
  it("counts per visitor and says how long to wait", () => {
    const limiter = new RateLimiter(2)
    expect([limiter.hit("a", 0), limiter.hit("a", 10)]).toEqual([0, 0])
    expect(limiter.hit("a", 20_000)).toBe(40)
    expect(limiter.hit("b", 20_000)).toBe(0)
    expect(limiter.hit("a", 60_000)).toBe(0)
  })

  it("never remembers more visitors than allowed", () => {
    const limiter = new RateLimiter(1, 2)
    limiter.hit("a", 0)
    limiter.hit("b", 50_000)
    limiter.hit("c", 61_000) // forgets a, keeps b
    expect(limiter.hit("b", 61_000)).toBeGreaterThan(0)
    limiter.hit("d", 61_000) // still full: starts afresh
    expect(limiter.hit("c", 61_000)).toBe(0)
  })
})
