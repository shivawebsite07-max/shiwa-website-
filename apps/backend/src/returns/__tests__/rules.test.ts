import { describe, expect, it } from "vitest"

import type { Snapshot } from "../../checkout/snapshot"
import {
  checkPiece,
  endOfDay,
  pickupFee,
  ruleFor,
  TAG,
  tidyTag,
  TOO_LATE,
  windowOf,
  type PackedPiece,
} from "../rules"
import { valueOfPieces, type Piece } from "../../refunds/amount"
import { chargesDue, shareReturn } from "../settle"

const SETTINGS = { return_window_days: 7, damage_report_hours: 48 }
/** Delivered on 1 Dec 2026, 23:30 in India */
const DELIVERED = new Date("2026-12-01T18:00:00Z")
const NORMAL = { returnable: true, made_for_you: false }
const at = (iso: string) => windowOf(DELIVERED, SETTINGS, new Date(iso))

describe("T18: the days for a return", () => {
  it("count from the day of delivery in India, to the end of the last one", () => {
    expect(endOfDay(DELIVERED, 0).toISOString()).toBe("2026-12-01T18:29:59.999Z")
    expect(at("2026-12-07T10:00:00Z")).toMatchObject({ can_return: true, can_report: false })
    expect(at("2026-12-08T18:29:59Z").can_return).toBe(true)
    expect(at("2026-12-08T18:30:00Z").can_return).toBe(false)
    expect(at("2026-12-09T10:00:00Z")).toMatchObject({ can_return: false, can_report: false })
  })

  it("48 hours for something damaged or wrong, to the minute", () => {
    expect(at("2026-12-03T18:00:00Z").can_report).toBe(true)
    expect(at("2026-12-03T18:00:01Z").can_report).toBe(false)
  })
})

describe("what is possible", () => {
  const early = at("2026-12-02T10:00:00Z")
  const later = at("2026-12-06T10:00:00Z")
  const over = at("2026-12-10T10:00:00Z")

  it("damaged, wrong or bad quality in time: everything, free, also for pieces that can't be returned", () => {
    for (const reason of ["damaged", "wrong_item", "quality"] as const) {
      for (const piece of [NORMAL, { returnable: false, made_for_you: true }]) {
        expect(ruleFor(piece, reason, early)).toEqual({
          at_fault: true,
          outcomes: ["exchange", "refund", "store_credit"],
          problem: null,
        })
      }
    }
  })

  it("not liked, or reported late: exchange or store credit, never the money", () => {
    for (const reason of ["not_liked", "damaged"] as const) {
      const rule = ruleFor(NORMAL, reason, later)
      expect(rule).toEqual({
        at_fault: false,
        outcomes: ["exchange", "store_credit"],
        problem: null,
      })
    }
    expect(ruleFor(NORMAL, "not_liked", early).outcomes).not.toContain("refund")
  })

  it("nothing for earrings, pieces made to order, and after the last day, with the reason", () => {
    expect(ruleFor({ ...NORMAL, returnable: false }, "not_liked", early).problem).toContain(
      "hygiene",
    )
    expect(ruleFor({ ...NORMAL, made_for_you: true }, "damaged", later).problem).toContain(
      "made for you",
    )
    expect(ruleFor(NORMAL, "not_liked", over)).toEqual({
      at_fault: false,
      outcomes: [],
      problem: TOO_LATE,
    })
  })

  it("the pickup costs once per return, and nothing as soon as one piece was our fault", () => {
    const fee = { reverse_pickup_fee_paise: 99_00 }
    expect(pickupFee([{ at_fault: false }, { at_fault: false }], fee)).toBe(99_00)
    expect(pickupFee([{ at_fault: false }, { at_fault: true }], fee)).toBe(0)
  })
})

describe("T19: the check against the packing record", () => {
  const packed: PackedPiece[] = [
    { id: "p1", order_id: "o", order_line_id: "a", tag_number: "SJ1", weight_dg: 500 },
    { id: "p2", order_id: "o", order_line_id: "a", tag_number: "SJ2", weight_dg: 530 },
    { id: "p3", order_id: "o", order_line_id: "b", tag_number: "SJ3", weight_dg: 200 },
  ]
  const look = (change: object = {}, used: string[] = []) => {
    const seen = { order_line_id: "a", tag: "SJ1", weight_dg: 500, photos_match: true, ...change }
    return checkPiece(seen, { packed, usedTags: new Set(used), toleranceDg: 5 })
  }

  it("passes with its tag, its weight within half a gram, and its photos", () => {
    expect(look()).toEqual({ problems: [], piece: packed[0] })
    for (const weight_dg of [495, 505]) expect(look({ weight_dg }).problems).toEqual([])
    for (const weight_dg of [494, 506, null])
      expect(look({ weight_dg }).problems).toEqual(["weight"])
  })

  it("fails for another piece, each time with the reason", () => {
    expect(look({ tag: null }).problems).toEqual(["tag_missing"])
    expect(look({ tag: "SJ9" }).problems).toEqual(["tag_unknown"])
    // Another piece of the same order isn't this one
    expect(look({ tag: "SJ3" }).problems).toEqual(["tag_unknown"])
    expect(look({}, ["SJ1"]).problems).toEqual(["tag_used"])
    expect(look({ photos_match: false }).problems).toEqual(["photos"])
    expect(look({ tag: null, weight_dg: 100, photos_match: false }).problems).toEqual([
      "tag_missing",
      "weight",
      "photos",
    ])
  })

  it("the same number is written in many ways", () => {
    expect(["SJ 104 233", "sj-104233", "SJ104233"].map(tidyTag)).toEqual(Array(3).fill("SJ104233"))
    for (const tag of ["SJ1", "104233"]) expect(TAG.test(tag)).toBe(true)
    for (const tag of ["", "SJ", "SJ_1", "A".repeat(21)]) expect(TAG.test(tag)).toBe(false)
  })
})

describe("what a return is worth", () => {
  const line = (order_line_id: string, quantity: number, to_pay_paise: number) => ({
    order_line_id,
    quantity,
    to_pay_paise,
  })
  const snapshot = {
    lines: [line("a", 2, 3000_01), line("b", 1, 500_00)],
    shipping_paise: 79_00,
    cod_fee_paise: 0,
    gift_wrap_paise: 0,
    grand_total_paise: 3579_01,
  } as unknown as Snapshot
  const piece = (
    order_line_id: string,
    outcome: "refund" | "store_credit" | "exchange",
    at_fault = true,
  ) => ({
    order_line_id,
    outcome,
    at_fault,
  })
  const share = (
    pieces: ReturnType<typeof piece>[],
    feePaise = 0,
    before: Piece[] = [],
    leftPaise = snapshot.grand_total_paise,
  ) => {
    // As the server works it out when the customer asks for the return: one piece after the other
    const sofar = [...before]
    const priced = pieces.map((one) => {
      const single = { order_line_id: one.order_line_id, quantity: 1 }
      const value_paise = valueOfPieces(snapshot, [single], sofar)
      sofar.push(single)
      return { ...one, value_paise, paid_paise: 0, round: 1 }
    })
    const chargesPaise = chargesDue(snapshot, priced)
    return shareReturn(priced, { feePaise, chargesPaise, leftPaise })
  }

  it("one piece: its share of the line, and both together exactly the line", () => {
    const first = share([piece("a", "refund")])
    const second = share([piece("a", "refund")], 0, [{ order_line_id: "a", quantity: 1 }])
    expect(first.money + second.money).toBe(3000_01)
    expect(first).toMatchObject({ credit: 0, exchange: 0 })
  })

  it("the whole order was damaged: delivery goes back too, but not when a piece is replaced", () => {
    const all = [piece("a", "refund"), piece("a", "refund"), piece("b", "refund")]
    expect(share(all).money).toBe(3579_01)
    const replaced = share([...all.slice(0, 2), piece("b", "exchange")])
    expect(replaced).toEqual({ money: 3000_01, credit: 500_00, exchange: 500_00 })
    expect(share(all.map((one) => ({ ...one, outcome: "store_credit" as const }))).credit).toBe(
      3579_01,
    )
  })

  it("the pickup fee comes off the store credit first, then off the exchange", () => {
    expect(share([piece("b", "store_credit", false)], 99_00)).toEqual({
      money: 0,
      credit: 401_00,
      exchange: 0,
    })
    expect(share([piece("b", "exchange", false)], 99_00)).toEqual({
      money: 0,
      credit: 401_00,
      exchange: 401_00,
    })
    const both = share([piece("b", "store_credit", false), piece("a", "exchange", false)], 99_00)
    expect(both.exchange).toBeGreaterThan(1500_00 - 1)
    expect(both.credit - both.exchange).toBe(401_00)
  })

  it("every piece brings what the customer was told, whatever the order of their wishes", () => {
    // The first piece of line "a" is worth one paisa more, and it is the one that is replaced
    expect(share([piece("a", "exchange"), piece("a", "refund")])).toEqual({
      money: 1500_00,
      credit: 1500_01,
      exchange: 1500_01,
    })
  })

  it("a part of the money went back before: the pieces share what is left, and never more", () => {
    const all = [piece("a", "refund"), piece("a", "exchange"), piece("b", "store_credit")]
    const some = share(all, 0, [], 3000_00)
    expect(some.money + some.credit).toBe(3000_00)
    expect(some.exchange).toBeLessThan(1500_01)
    expect(share(all, 0, [], 0)).toEqual({ money: 0, credit: 0, exchange: 0 })
    // Enough is left: nothing changes
    expect(share(all, 0, [], 3500_01)).toEqual(share(all))
  })

  it("a second round asks only for what is still due", () => {
    const one = (order_line_id: string, round: number, value_paise: number, paid_paise = 0) => ({
      order_line_id,
      outcome: "refund" as const,
      at_fault: true,
      value_paise,
      paid_paise,
      round,
    })
    const row = (
      part: "money" | "credit",
      amount_paise: number,
      status: "completed" | "rejected",
    ) => ({
      round: 1,
      part,
      status,
      amount_paise,
    })
    const [a, b, c] = [one("a", 2, 1500_01), one("a", 1, 1500_00), one("b", 1, 500_00)]
    const charges = chargesDue(snapshot, [a, b, c])
    expect(charges).toBeGreaterThan(0)
    // The money for the first piece was refused, and delivery was to go back with it
    const credit = row("credit", 2000_00, "completed")
    const swapped = [
      a,
      { ...b, outcome: "store_credit" as const },
      { ...c, outcome: "store_credit" as const },
    ]
    const refused = row("money", 1500_01 + charges, "rejected")
    expect(chargesDue(snapshot, swapped, [credit, refused])).toBe(charges)
    // Delivery went back with the others, or a part of it
    expect(chargesDue(snapshot, [a, b, c], [row("money", 2000_00 + charges, "completed")])).toBe(0)
    expect(chargesDue(snapshot, [a, b, c], [row("money", 2010_00, "completed")])).toBe(
      charges - 10_00,
    )
    // One half of a piece has gone back: the rest of it is due, and nothing twice
    const rest = [one("a", 2, 1500_01, 400_00)]
    expect(shareReturn(rest, { feePaise: 0, chargesPaise: 0, leftPaise: 9000_00 })).toEqual({
      money: 1100_01,
      credit: 0,
      exchange: 0,
    })
  })

  it("the pickup costs more than the piece is worth: nothing is left, and never less than nothing", () => {
    expect(share([piece("b", "store_credit", false)], 600_00)).toEqual({
      money: 0,
      credit: 0,
      exchange: 0,
    })
  })
})
