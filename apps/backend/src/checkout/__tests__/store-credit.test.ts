import { describe, expect, it } from "vitest"

import { creditToUse, LEAST_PAYMENT_PAISE } from "../store-credit"

describe("how much store credit an order takes", () => {
  it.each([
    [1249_00, 200_00, 200_00, "a part"],
    [1249_00, 1249_00, 1249_00, "exactly everything"],
    [1249_00, 9000_00, 1249_00, "never more than the total"],
    [1249_00, 0, 0, "none"],
    [0, 500_00, 0, "nothing to pay"],
    [1249_00, 1248_50, 1248_00, "Razorpay takes no 50 paise: one rupee stays"],
    [1249_00, 1248_00, 1248_00, "one rupee is enough"],
    [50, 20, 0, "less than a rupee in all"],
  ])("total %i, credit %i: %i (%s)", (total, available, used) => {
    expect(creditToUse(total, available)).toBe(used)
  })

  it("leaves nothing, or enough for a payment, whatever the amounts are", () => {
    for (let total = 1; total <= 400; total += 7) {
      for (let available = 0; available <= 500; available += 3) {
        const used = creditToUse(total, available)
        expect(used).toBeGreaterThanOrEqual(0)
        expect(used).toBeLessThanOrEqual(Math.min(total, available))
        const left = total - used
        expect(left === 0 || left >= Math.min(total, LEAST_PAYMENT_PAISE)).toBe(true)
      }
    }
  })
})
