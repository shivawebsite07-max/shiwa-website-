/**
 * What may come back, until when, and what the customer can get for it (Task 7.4; RX-01 to RX-03; PRD §11, §21; decisions 12, 14, C5, C9 and the
 * owner's answers of 27 Dec 2026; T18; ADR 0037). Pure. The numbers come from the shop settings.
 */
import type { Setting } from "../settings"

export const RETURN_REASONS = ["damaged", "wrong_item", "quality", "not_liked"] as const
export type ReturnReason = (typeof RETURN_REASONS)[number]
export const OUTCOMES = ["exchange", "store_credit", "refund"] as const
export type Outcome = (typeof OUTCOMES)[number]

const HOUR = 3_600_000
/** India has no summer time */
const IST = 5.5 * HOUR
/** The last moment of the day in India that is so many days later */
export function endOfDay(from: Date, days: number): Date {
  const there = new Date(from.getTime() + IST)
  const next = Date.UTC(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate() + days + 1)
  return new Date(next - IST - 1)
}

export type Window = {
  /** Until the end of this day a piece that isn't liked can come back */
  until: Date
  /** Until this moment something damaged or wrong can be reported */
  damage_until: Date
  can_return: boolean
  can_report: boolean
}
export function windowOf(
  deliveredAt: Date,
  {
    return_window_days,
    damage_report_hours,
  }: Pick<Setting<"returns">, "return_window_days" | "damage_report_hours">,
  now: Date,
): Window {
  const until = endOfDay(deliveredAt, return_window_days)
  const damage_until = new Date(deliveredAt.getTime() + damage_report_hours * HOUR)
  return { until, damage_until, can_return: now <= until, can_report: now <= damage_until }
}

export type Rule =
  | { at_fault: boolean; outcomes: readonly Outcome[]; problem: null }
  | { at_fault: false; outcomes: readonly []; problem: string }

export const TOO_LATE = "The days for returning this order are over."
const no = (problem: string): Rule => ({ at_fault: false, outcomes: [], problem })

/** `returnable`: the switch on the product (earrings, customised pieces). `made_for_you`: it was made after the order. */
export function ruleFor(
  { returnable, made_for_you }: { returnable: boolean; made_for_you: boolean },
  reason: ReturnReason,
  window: Window,
): Rule {
  // Reported later, it counts as a change of mind (the owner's answers of 27 Dec 2026)
  if (reason !== "not_liked" && window.can_report) {
    return { at_fault: true, outcomes: ["exchange", "refund", "store_credit"], problem: null }
  }
  if (!window.can_return) return no(TOO_LATE)
  if (made_for_you) return no("This piece was made for you, so it can't be returned.")
  if (!returnable) {
    return no(
      "For hygiene reasons, or because it was customised, this piece can't be returned. Damaged or wrong pieces can, if you tell us in time.",
    )
  }
  return { at_fault: false, outcomes: ["exchange", "store_credit"], problem: null }
}

/** ₹99 for the pickup, once per return. Free as soon as one piece in it was damaged or wrong: the courier comes anyway. */
export const pickupFee = (
  pieces: readonly { at_fault: boolean }[],
  { reverse_pickup_fee_paise }: Pick<Setting<"returns">, "reverse_pickup_fee_paise">,
): number => (pieces.some(({ at_fault }) => at_fault) ? 0 : reverse_pickup_fee_paise)

/** "SJ 104 233", "sj-104233" and "SJ104233" are the same tag */
export const tidyTag = (tag: string): string => tag.toUpperCase().replace(/[\s-]/g, "")
export const TAG = /^[A-Z0-9]{3,20}$/

export type PackedPiece = {
  id: string
  order_id: string
  order_line_id: string
  tag_number: string
  weight_dg: number
}
export type Seen = {
  order_line_id: string
  /** Null: there is no tag, or it is broken */
  tag: string | null
  weight_dg: number | null
  photos_match: boolean
}
export const CHECK_PROBLEMS = {
  tag_missing: "the numbered tag is missing or broken",
  tag_unknown: "the number of the tag isn't the one we sent",
  tag_used: "a piece with this tag has come back before",
  weight: "the weight isn't the one of the piece we sent",
  photos: "it doesn't look like the piece in our photos",
} as const
export type CheckProblem = keyof typeof CHECK_PROBLEMS

/** Compares a piece with what was packed (AD-20, T19). Nothing in the list: it has passed. */
export function checkPiece(
  { order_line_id, tag, weight_dg, photos_match }: Seen,
  {
    packed,
    usedTags,
    toleranceDg,
  }: { packed: readonly PackedPiece[]; usedTags: ReadonlySet<string>; toleranceDg: number },
): { problems: CheckProblem[]; piece: PackedPiece | null } {
  const problems: CheckProblem[] = []
  const piece =
    packed.find((one) => one.tag_number === tag && one.order_line_id === order_line_id) ?? null
  if (tag === null) problems.push("tag_missing")
  else if (!piece) problems.push("tag_unknown")
  else if (usedTags.has(tag)) problems.push("tag_used")
  // Without its tag we don't know which piece it should be. Then it must weigh as much as one of them
  const wanted = piece ? [piece] : packed.filter((one) => one.order_line_id === order_line_id)
  const near = (one: PackedPiece) =>
    weight_dg !== null && Math.abs(one.weight_dg - weight_dg) <= toleranceDg
  if (!wanted.some(near)) problems.push("weight")
  if (!photos_match) problems.push("photos")
  return { problems, piece }
}
