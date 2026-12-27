import { describe, expect, it } from "vitest"

import { cashPayment, creditEnds, creditPayment, isCash, isCredit } from "../types"

describe("payments without a gateway", () => {
  it("are told apart by their id", () => {
    const [cash, credit, online] = [cashPayment("order_1"), creditPayment("order_1"), "pay_1"]
    expect([cash, credit, online].map(isCash)).toEqual([true, false, false])
    expect([cash, credit, online].map(isCredit)).toEqual([false, true, false])
  })
})

describe("when store credit ends", () => {
  const from = new Date("2026-12-27T10:00:00Z")
  it("never, unless the setting says so", () => {
    expect(creditEnds(0, from)).toBeNull()
    expect(creditEnds(365, from)?.toISOString()).toBe("2027-12-27T10:00:00.000Z")
  })
})
