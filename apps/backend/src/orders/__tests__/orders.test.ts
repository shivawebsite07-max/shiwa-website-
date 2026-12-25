import { describe, expect, it } from "vitest"

import { financialYear, invoiceNumberText } from "../books"
import { DONE, FIRST, MOVES, shownStatus, STATUSES, type OrderStatus } from "../moves"
import { canMove } from "../order-ops"

const reached = (from: OrderStatus, seen = new Set<OrderStatus>()): Set<OrderStatus> => {
  if (!seen.has(from)) {
    seen.add(from)
    MOVES[from].forEach((to) => reached(to, seen))
  }
  return seen
}

// The database's own copy of the list is compared in integration-tests/http/order-ops.spec.ts
describe("moves of an order (PRD §10)", () => {
  it("every status can be reached, and none leads to itself", () => {
    expect([...reached(FIRST)].sort()).toEqual([...STATUSES].sort())
    for (const status of STATUSES) expect(MOVES[status]).not.toContain(status)
  })

  it("packed orders can't be cancelled, and nothing leaves the shop unpaid or unconfirmed", () => {
    const after = (status: OrderStatus) => STATUSES.filter((from) => MOVES[from].includes(status))
    expect(after("cancelled").sort()).toEqual(["cod_confirmed", "cod_placed", "on_hold", "paid"])
    expect(after("packed").sort()).toEqual(["cod_confirmed", "paid"])
    expect(after("paid").sort()).toEqual(["on_hold", "pending_payment"])
  })

  it("an order on hold only goes back to where it was, or is cancelled", () => {
    const held = { status: "on_hold", heldFrom: "paid" } as const
    expect(canMove(held, "paid")).toBe(true)
    expect(canMove(held, "cancelled")).toBe(true)
    expect(canMove(held, "cod_confirmed")).toBe(false)
    expect(canMove(held, "packed")).toBe(false)
  })

  it("AC-05: an order that is on its way, in either direction, still needs the address", () => {
    for (const status of ["paid", "shipped", "rto", "return_requested", "qc_passed"] as const) {
      expect(DONE).not.toContain(status)
    }
  })

  it("AD-17: customers aren't told that their order is being checked", () => {
    expect(shownStatus("on_hold")).toBe(shownStatus("paid"))
    expect(shownStatus("cod_placed")).toBe("placed")
    expect(shownStatus("closed")).toBe("delivered")
  })
})

describe("invoice numbers", () => {
  it("the year starts on 1 April, by the clock in India", () => {
    expect(financialYear(new Date("2027-03-31T18:29:59Z"))).toBe("26-27")
    expect(financialYear(new Date("2027-03-31T18:30:00Z"))).toBe("27-28")
    expect(financialYear(new Date("2026-12-31T20:00:00Z"))).toBe("26-27")
    expect(financialYear(new Date("2099-05-01T00:00:00Z"))).toBe("99-00")
  })

  it("stays within GST's 16 characters", () => {
    expect(invoiceNumberText("26-27", 1)).toBe("SJ/26-27/000001")
    expect(invoiceNumberText("26-27", 9_999_999)).toHaveLength(16)
  })
})
