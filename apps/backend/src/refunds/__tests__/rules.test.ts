/** Who must approve a refund (Task 7.2; PRD §11 "Who can approve what"; decision 13). */
import { describe, expect, it } from "vitest"

import { approvalFor, MAX_FAILURES, nextTry, REFUND_TYPES, refuseApprover } from "../rules"

const LIMIT = 2_500_00
const at = (orderSumPaise: number, ownAmount = false) => ({
  orderSumPaise,
  limitPaise: LIMIT,
  ownAmount,
})

describe("approvalFor", () => {
  it("follows the table of the PRD", () => {
    const table = Object.fromEntries(
      REFUND_TYPES.map((type) => [
        type,
        [approvalFor(type, at(LIMIT)), approvalFor(type, at(LIMIT + 1))],
      ]),
    )
    expect(table).toEqual({
      auto_cancel: ["none", "none"],
      auto_double_payment: ["none", "none"],
      auto_late_payment: ["none", "none"],
      return_qc_passed: ["one", "two"],
      goodwill: ["two", "two"],
      partial: ["two", "two"],
    })
  })
  it("another amount than the shop worked out always needs two people", () => {
    expect(approvalFor("return_qc_passed", at(100, true))).toBe("two")
  })
})

describe("refuseApprover", () => {
  const who = (by: string, isOwner = true) => ({ by, requestedBy: "user_a", isOwner })
  it("two people: never the one who asked, and only owner or partner", () => {
    expect(refuseApprover("two", who("user_a"))).toMatch(/Another person/)
    expect(refuseApprover("two", who("user_b"))).toBeNull()
    expect(refuseApprover("two", who("user_b", false))).toMatch(/owner or partner/)
  })
  it("one person may approve their own, automatic ones nobody", () => {
    expect(refuseApprover("one", who("user_a", false))).toBeNull()
    expect(refuseApprover("none", who("user_b"))).toMatch(/no approval/)
  })
})

it("tries three times, later each time, and then leaves it to a person", () => {
  const now = new Date("2026-12-27T10:00:00Z")
  const times = Array.from({ length: MAX_FAILURES }, (_, i) => nextTry(i + 1, now)?.toISOString())
  expect(times).toEqual(["2026-12-27T10:30:00.000Z", "2026-12-27T16:00:00.000Z", undefined])
})
