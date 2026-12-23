import { describe, expect, it } from "vitest"

import { SETTINGS } from "../../settings"
import {
  codProblemAt,
  evaluateCheckoutRules,
  type CheckoutFacts,
  type CheckoutRules,
} from "../rules"

const standard: CheckoutRules = {
  cod: SETTINGS.cod.parse({}),
  order_checks: SETTINGS.order_checks.parse({}),
  switches: SETTINGS.switches.parse({}),
}
const cod = (change: Partial<CheckoutRules["cod"]>): CheckoutRules => ({
  ...standard,
  cod: { ...standard.cod, ...change },
})
const usual: CheckoutFacts = {
  total_paise: 1_500_00,
  pincode: "110043",
  courier: { deliverable: true, codAvailable: true },
  payment: "online",
  customer: { cod_blocked: false, refusals: 0, previous_cod_orders: 0 },
  recent_orders: { phone: 0, address: 0, network: 0 },
  tried_blocked_pincode: false,
  tax_identity: null,
}
const check = (change: Partial<CheckoutFacts> = {}, rules = standard) =>
  evaluateCheckoutRules({ ...usual, ...change }, rules)
const customer = (change: Partial<CheckoutFacts["customer"]>) => ({
  customer: { ...usual.customer, ...change },
})
const recent = (change: Partial<CheckoutFacts["recent_orders"]>) => ({
  recent_orders: { ...usual.recent_orders, ...change },
})

describe("cash on delivery (CO-07)", () => {
  it("allows a usual order and asks for nothing", () => {
    expect(check()).toEqual({
      codAllowed: true,
      codReason: null,
      panRequired: false,
      holdForReview: false,
      reviewReasons: [],
    })
  })

  it("T13: allows exactly the limit, and explains one paisa more", () => {
    expect(check({ total_paise: 5_000_00 }).codAllowed).toBe(true)
    expect(check({ total_paise: 5_000_01 })).toMatchObject({
      codAllowed: false,
      codReason: {
        code: "over_limit",
        text: "Cash on delivery is available up to ₹5,000. Please pay online.",
      },
    })
  })

  it("never allows ₹2 lakh in cash with the fee, whatever a wrong setting says (CO-16)", () => {
    // More than the settings page accepts
    const wrong = cod({ cod_max_order_paise: 10_00_000_00 })
    expect(check({ total_paise: 1_99_950_99 }, wrong).codAllowed).toBe(true)
    for (const total_paise of [1_99_951_00, 2_00_000_00, 2_00_000_01, 9_99_999_00]) {
      expect(check({ total_paise }, wrong).codReason?.code).toBe("legal_limit")
    }
    expect(
      check({ total_paise: 1_99_999_99 }, cod({ ...wrong.cod, cod_fee_paise: 0 })).codAllowed,
    ).toBe(true)
    // The highest limit that the settings page does accept
    const highest = cod({ cod_max_order_paise: 1_99_999_99, cod_fee_paise: 0 })
    expect(check({ total_paise: 1_99_999_99 }, highest).codAllowed).toBe(true)
    expect(check({ total_paise: 2_00_000_00 }, highest).codAllowed).toBe(false)
  })

  it("can be switched off, also with a limit of ₹0", () => {
    const off = { ...standard, switches: { cod_enabled: false } }
    expect(check({}, off).codReason?.code).toBe("switched_off")
    expect(check({}, cod({ cod_max_order_paise: 0 })).codReason?.code).toBe("switched_off")
  })

  it("depends on the place", () => {
    const blocked = cod({ cod_blocked_pincodes: ["110001", "110040-110043"] })
    expect(check({}, blocked).codReason).toEqual({
      code: "pincode",
      text: "Cash on delivery isn't available at pincode 110043. Please pay online.",
    })
    expect(check({ pincode: "110044" }, blocked).codAllowed).toBe(true)
    const noCash = { deliverable: true, codAvailable: false }
    expect(check({ courier: noCash }).codReason?.code).toBe("pincode")
    const nobody = { deliverable: false, codAvailable: false }
    expect(check({ courier: nobody }).codReason?.code).toBe("not_deliverable")
    expect(check({ pincode: null }).codReason?.code).toBe("no_address")
    // Above the limit an address wouldn't help
    expect(check({ pincode: null, total_paise: 6_000_00 }).codReason?.code).toBe("over_limit")
    expect(codProblemAt("110043", usual.courier, standard)).toBeNull()
    expect(codProblemAt("110043", usual.courier, blocked)?.code).toBe("pincode")
  })

  it("stops after the second refused parcel or by hand, without saying why", () => {
    expect(check(customer({ refusals: 1 })).codAllowed).toBe(true)
    const second = check(customer({ refusals: 2 })).codReason
    expect(second?.code).toBe("customer")
    expect(second?.text).not.toMatch(/refus|block/i)
    expect(check(customer({ refusals: 2 }), cod({ cod_max_refusals: 3 })).codAllowed).toBe(true)
    expect(check(customer({ cod_blocked: true })).codReason).toEqual(second)
  })
})

describe("PAN (CO-16)", () => {
  it.each([
    [2_00_000_00, false],
    [2_00_000_01, true],
  ])("for %i paise: %s", (total_paise, panRequired) => {
    expect(check({ total_paise }).panRequired).toBe(panRequired)
  })
})

describe("orders to check by hand (AD-17)", () => {
  const reasons = (change: Partial<CheckoutFacts>, rules = standard) => {
    const { holdForReview, reviewReasons } = check(change, rules)
    expect(holdForReview).toBe(reviewReasons.length > 0)
    return reviewReasons
  }

  it("from ₹10,000 on", () => {
    expect(reasons({ total_paise: 9_999_99 })).toEqual([])
    expect(reasons({ total_paise: 10_000_00 })).toEqual(["high_value"])
  })

  it("a first cash order above ₹3,000", () => {
    const first = { payment: "cod" as const, total_paise: 3_000_01 }
    expect(reasons(first)).toEqual(["first_cod"])
    expect(reasons({ ...first, total_paise: 3_000_00 })).toEqual([])
    expect(reasons({ ...first, payment: "online" })).toEqual([])
    expect(reasons({ ...first, ...customer({ previous_cod_orders: 1 }) })).toEqual([])
  })

  it.each(["phone", "address", "network"] as const)("the third order from one %s", (what) => {
    expect(reasons(recent({ [what]: 1 }))).toEqual([])
    expect(reasons(recent({ [what]: 2 }))).toEqual([`many_orders_${what}`])
  })

  it("a pincode where cash is blocked, also when it was only tried", () => {
    expect(reasons({}, cod({ cod_blocked_pincodes: ["110043"] }))).toEqual(["blocked_pincode"])
    expect(reasons({ tried_blocked_pincode: true })).toEqual(["blocked_pincode"])
  })

  it("no PAN, but only where one is needed; several reasons at once", () => {
    expect(reasons({ tax_identity: "form97" })).toEqual([])
    expect(reasons({ tax_identity: "form97", total_paise: 2_00_000_01 })).toEqual([
      "high_value",
      "form97",
    ])
    expect(reasons({ tax_identity: "pan", total_paise: 2_00_000_01 })).toEqual(["high_value"])
  })
})
