/**
 * Whether cash on delivery is possible, whether a PAN is needed, and whether an order must be checked by hand
 * (Task 5.4; CO-07, CO-16, AD-17, PRD §20 and §21, T13; docs/adr/0021). Pure: facts.ts collects the facts.
 */
import { formatINR, type Paise } from "../lib/money"
import { LEGAL_CASH_LIMIT_PAISE, PAN_ABOVE_PAISE, type Setting } from "../settings"
import { coversPincode } from "../settings/pincode-list"

export type CheckoutRules = {
  cod: Pick<
    Setting<"cod">,
    "cod_max_order_paise" | "cod_fee_paise" | "cod_blocked_pincodes" | "cod_max_refusals"
  >
  order_checks: Pick<
    Setting<"order_checks">,
    "high_value_review_paise" | "first_cod_review_paise" | "velocity_orders_24h"
  >
  switches: Pick<Setting<"switches">, "cod_enabled">
}

export type CheckoutFacts = {
  /** Pieces after discounts plus delivery and extras. Without the COD fee, which only cash orders pay. */
  total_paise: Paise
  /** null while the cart has no address */
  pincode: string | null
  /** Whether a courier goes there and takes cash */
  courier: { deliverable: boolean; codAvailable: boolean }
  payment: "cod" | "online"
  customer: {
    /** Staff blocked this customer or phone number */
    cod_blocked: boolean
    /** Parcels that this customer or phone number refused */
    refusals: number
    previous_cod_orders: number
  }
  /** Other orders in the last 24 hours */
  recent_orders: { phone: number; address: number; network: number }
  /** In the last 24 hours, with this phone number */
  tried_blocked_pincode: boolean
  tax_identity: "pan" | "form97" | null
}

export const COD_PROBLEMS = [
  "switched_off",
  "over_limit",
  "legal_limit",
  "no_address",
  "not_deliverable",
  "pincode",
  "customer",
] as const
export type CodProblem = { code: (typeof COD_PROBLEMS)[number]; text: string }

/** For staff. Customers never see these: they would show how to get around the checks. */
export const REVIEW_REASONS = {
  high_value: "High order value",
  first_cod: "First cash order of this customer, above the set amount",
  many_orders_phone: "Many orders from this phone number in 24 hours",
  many_orders_address: "Many orders to this address in 24 hours",
  many_orders_network: "Many orders from this internet connection in 24 hours",
  blocked_pincode: "Pincode where cash on delivery is blocked",
  form97: "No PAN: complete Form 97 with the customer before packing",
} as const
export type ReviewReason = keyof typeof REVIEW_REASONS

export type CheckoutDecision = {
  codAllowed: boolean
  codReason: CodProblem | null
  panRequired: boolean
  holdForReview: boolean
  reviewReasons: ReviewReason[]
}

/** The part of the COD rules that only depends on the place (PD-09). */
export function codProblemAt(
  pincode: string,
  courier: CheckoutFacts["courier"],
  { cod, switches }: Pick<CheckoutRules, "cod" | "switches">,
): CodProblem | null {
  if (!switches.cod_enabled || cod.cod_max_order_paise <= 0) {
    return {
      code: "switched_off",
      text: "Cash on delivery isn't available right now. Please pay online.",
    }
  }
  if (!courier.deliverable) {
    return { code: "not_deliverable", text: `We can't deliver to pincode ${pincode} yet.` }
  }
  if (!courier.codAvailable || coversPincode(cod.cod_blocked_pincodes, pincode)) {
    return {
      code: "pincode",
      text: `Cash on delivery isn't available at pincode ${pincode}. Please pay online.`,
    }
  }
  return null
}

function codProblem(facts: CheckoutFacts, rules: CheckoutRules): CodProblem | null {
  const { cod, switches } = rules
  const limit = cod.cod_max_order_paise
  const off = codProblemAt("", { deliverable: true, codAvailable: true }, { cod, switches })
  if (off) return off
  if (facts.total_paise > limit && limit < LEGAL_CASH_LIMIT_PAISE) {
    return {
      code: "over_limit",
      text: `Cash on delivery is available up to ${formatINR(limit)}. Please pay online.`,
    }
  }
  // Fixed by law, whatever the settings say. The courier collects the fee too, so it counts.
  if (facts.total_paise + cod.cod_fee_paise >= LEGAL_CASH_LIMIT_PAISE) {
    return {
      code: "legal_limit",
      text: `By law, orders of ${formatINR(LEGAL_CASH_LIMIT_PAISE)} or more can't be paid in cash. Please pay online.`,
    }
  }
  if (facts.pincode === null) {
    return {
      code: "no_address",
      text: "Enter your delivery address to see if cash on delivery is available.",
    }
  }
  const place = codProblemAt(facts.pincode, facts.courier, rules)
  if (place) return place
  if (facts.customer.cod_blocked || facts.customer.refusals >= cod.cod_max_refusals) {
    // Doesn't say why: anybody can type somebody else's phone number
    return {
      code: "customer",
      text: "Cash on delivery isn't available for this order. Please pay online.",
    }
  }
  return null
}

function reviewReasons(facts: CheckoutFacts, rules: CheckoutRules): ReviewReason[] {
  const { high_value_review_paise, first_cod_review_paise, velocity_orders_24h } =
    rules.order_checks
  const { total_paise: total, recent_orders: recent } = facts
  // This order is one of them
  const many = (others: number): boolean => others + 1 >= velocity_orders_24h
  const found: Record<ReviewReason, boolean> = {
    high_value: total >= high_value_review_paise,
    first_cod:
      facts.payment === "cod" &&
      facts.customer.previous_cod_orders === 0 &&
      total > first_cod_review_paise,
    many_orders_phone: many(recent.phone),
    many_orders_address: many(recent.address),
    many_orders_network: many(recent.network),
    blocked_pincode:
      facts.tried_blocked_pincode ||
      coversPincode(rules.cod.cod_blocked_pincodes, facts.pincode ?? ""),
    form97: total > PAN_ABOVE_PAISE && facts.tax_identity === "form97",
  }
  return (Object.keys(REVIEW_REASONS) as ReviewReason[]).filter((reason) => found[reason])
}

export function evaluateCheckoutRules(
  facts: CheckoutFacts,
  rules: CheckoutRules,
): CheckoutDecision {
  const codReason = codProblem(facts, rules)
  const reasons = reviewReasons(facts, rules)
  return {
    codAllowed: codReason === null,
    codReason,
    panRequired: facts.total_paise > PAN_ABOVE_PAISE,
    holdForReview: reasons.length > 0,
    reviewReasons: reasons,
  }
}
