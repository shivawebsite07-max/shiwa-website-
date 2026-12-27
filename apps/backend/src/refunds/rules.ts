/** The kinds of refunds and who must agree (Task 7.2; PRD §11 "Who can approve what"; AD-16; decision 13; ADR 0035). */
import type { Paise } from "../lib/money"

export const REFUND_TYPES = [
  "auto_cancel",
  "auto_double_payment",
  "auto_late_payment",
  "return_qc_passed",
  "goodwill",
  "partial",
] as const
export type RefundType = (typeof REFUND_TYPES)[number]

export const REFUND_STATUSES = [
  "requested",
  "approved",
  "rejected",
  "started",
  "completed",
  "failed",
] as const
export type RefundStatus = (typeof REFUND_STATUSES)[number]

/** `original`: the way it was paid online. A cash customer chooses one of the others (Task 7.3) */
export const REFUND_WAYS = ["original", "store_credit", "upi", "bank"] as const
export type RefundWay = (typeof REFUND_WAYS)[number]

/**
 * - `none`: the shop's own rules say so. The owner sees them in a daily list
 * - `one`: one person who may approve, also the one who asked
 * - `two`: owner or partner, and never the one who asked
 *
 * Money for a cash order is paid out by the owner alone, whatever its kind (Task 7.3): that is a step of its own after the approval.
 */
export type Approval = "none" | "one" | "two"

export function approvalFor(
  type: RefundType,
  {
    orderSumPaise,
    limitPaise,
    ownAmount,
  }: {
    /** All refunds of the order together, with this one. Otherwise three small ones would get past the limit */
    orderSumPaise: Paise
    /** `refund_single_approver_limit_paise` */
    limitPaise: Paise
    /** Somebody has entered another amount than the shop worked out */
    ownAmount: boolean
  },
): Approval {
  switch (type) {
    case "auto_cancel":
    case "auto_double_payment":
    case "auto_late_payment":
      return "none"
    case "return_qc_passed":
      return orderSumPaise > limitPaise || ownAmount ? "two" : "one"
    default:
      return "two"
  }
}

const STRICT: readonly Approval[] = ["none", "one", "two"]
export const strictest = (a: Approval, b: Approval): Approval =>
  STRICT.indexOf(a) > STRICT.indexOf(b) ? a : b

/** Why this person can't approve, or null */
export function refuseApprover(
  approval: Approval,
  { by, requestedBy, isOwner }: { by: string; requestedBy: string | null; isOwner: boolean },
): string | null {
  if (approval === "none") return "This refund needs no approval."
  if (approval === "one") return null
  if (by === requestedBy) {
    return "Another person must approve this refund, not the one who asked for it."
  }
  return isOwner ? null : "Only the owner or partner can approve this refund."
}

/** After a refusal or a failure at Razorpay: when to try again. After the third time a person must look (PRD §11). */
const PAUSE_MINUTES = [30, 6 * 60]
export const MAX_FAILURES = PAUSE_MINUTES.length + 1
export const nextTry = (failures: number, now: Date): Date | null => {
  const minutes = PAUSE_MINUTES[failures - 1]
  return minutes === undefined ? null : new Date(now.getTime() + minutes * 60_000)
}
