/**
 * Whether a coupon may be used, what to tell the customer if not, and the saving for paying online (Task 5.5; OF-01,
 * OF-03, CT-03, CO-13, PD-16, T08; docs/adr/0022). Pure: coupons.ts and facts.ts collect what is needed.
 */
import { formatINR, percentOf, shareOut, type Paise } from "../lib/money"
import { formatIstDateTime } from "../lib/time"
import type { Setting } from "../settings"

export const COUPON_KINDS = ["percent", "flat", "free_shipping", "buy_get"] as const
export type CouponKind = (typeof COUPON_KINDS)[number]

export type Coupon = {
  promotion_id: string
  code: string
  title: string
  kind: CouponKind
  /** Hundredths of a percent, only for "percent" */
  value_bp: number
  /** Only for "flat" */
  value_paise: Paise
  /** Only for "buy_get": the cheapest pieces are free, once per order */
  buy_quantity: number
  get_quantity: number
  active: boolean
  listed: boolean
  starts_at: Date | null
  ends_at: Date | null
  min_order_paise: Paise
  first_order_only: boolean
  online_only: boolean
  per_customer_limit: number | null
  total_limit: number | null
  category_ids: string[]
  category_names: string[]
}

export type CouponFacts = {
  /** Pieces in the cart, GST included, before the coupon */
  pieces_paise: Paise
  /** How many of them this coupon is for */
  matching_pieces: number
  /** The order is large enough for free delivery anyway */
  delivery_is_free: boolean
  /** null while the customer hasn't chosen: the rule is then checked when paying */
  payment: "cod" | "online" | null
  /** By everybody else */
  uses: number
  /** By this customer, in other carts */
  own_uses: number
  /** This customer has ordered before */
  ordered_before: boolean
  now: Date
}

export type CouponProblem = {
  code:
    | "unknown"
    | "not_started"
    | "expired"
    | "limit_reached"
    | "empty_cart"
    | "first_order_only"
    | "already_used"
    | "online_only"
    | "wrong_items"
    | "below_minimum"
    | "more_pieces"
    | "no_effect"
    | "phone_needed"
  text: string
  /** Only for "below_minimum" */
  missing_paise?: Paise
}

export const UNKNOWN_COUPON: CouponProblem = {
  code: "unknown",
  text: "This coupon code isn't valid. Please check the spelling.",
}
export const NO_EFFECT: CouponProblem = {
  code: "no_effect",
  text: "This coupon doesn't lower the price of this order.",
}
export const PHONE_NEEDED: CouponProblem = {
  code: "phone_needed",
  text: "Please add your delivery address first: this coupon has a limit per customer.",
}

const pieces = (count: number): string => (count === 1 ? "1 piece" : `${count} pieces`)
const percent = (bp: number): string => `${bp / 100}%`

/** Null = it can be used. The order matters: what the customer can't change comes first. */
export function couponProblem(coupon: Coupon | null, facts: CouponFacts): CouponProblem | null {
  if (!coupon?.active) return UNKNOWN_COUPON
  if (coupon.starts_at && facts.now < coupon.starts_at) {
    const text = `This coupon starts on ${formatIstDateTime(coupon.starts_at)}.`
    return { code: "not_started", text }
  }
  if (coupon.ends_at && facts.now >= coupon.ends_at) {
    const text = `This coupon ended on ${formatIstDateTime(coupon.ends_at)}.`
    return { code: "expired", text }
  }
  if (coupon.total_limit !== null && facts.uses >= coupon.total_limit) {
    return { code: "limit_reached", text: "This coupon has been used up." }
  }
  if (facts.pieces_paise <= 0) {
    return { code: "empty_cart", text: "Your cart is empty. Add a piece first." }
  }
  if (coupon.first_order_only && facts.ordered_before) {
    return { code: "first_order_only", text: "This coupon is only for a first order." }
  }
  if (coupon.per_customer_limit !== null && facts.own_uses >= coupon.per_customer_limit) {
    return { code: "already_used", text: "You have already used this coupon." }
  }
  if (coupon.online_only && facts.payment === "cod") {
    return { code: "online_only", text: "This coupon works only when you pay online." }
  }
  if (facts.matching_pieces === 0) {
    const text =
      coupon.category_names.length > 0
        ? `This coupon is only for: ${coupon.category_names.join(", ")}.`
        : "This coupon isn't for the pieces in your cart."
    return { code: "wrong_items", text }
  }
  const missing = coupon.min_order_paise - facts.pieces_paise
  if (missing > 0) {
    const text = `Add pieces for ${formatINR(missing)} more to use this coupon (from ${formatINR(coupon.min_order_paise)}).`
    return { code: "below_minimum", text, missing_paise: missing }
  }
  const needed = coupon.buy_quantity + coupon.get_quantity - facts.matching_pieces
  if (coupon.kind === "buy_get" && needed > 0) {
    return { code: "more_pieces", text: `${couponLabel(coupon)}: add ${pieces(needed)} more.` }
  }
  if (coupon.kind === "free_shipping" && facts.delivery_is_free) {
    const text = "Delivery is already free for this order, so you don't need this coupon."
    return { code: "no_effect", text }
  }
  return null
}

/** One line of the cart, with the discount that Medusa has saved for it. `fits`: the coupon is for this piece */
export type DiscountedLine = {
  quantity: number
  gross_paise: Paise
  discount_paise: Paise
  fits: boolean
}

/**
 * Whether Medusa's discount belongs to this coupon and to these pieces (docs/adr/0032). Medusa saves changed pieces first and their new
 * discount a moment later; whoever pays in between would pay far too little. So the amount is worked out here once more, by itself.
 * A paisa of difference is rounding: Medusa keeps fractions of a paisa.
 */
export function discountIsRight(
  coupon: Pick<
    Coupon,
    "kind" | "value_bp" | "value_paise" | "buy_quantity" | "get_quantity"
  > | null,
  lines: readonly DiscountedLine[],
): boolean {
  const near = (a: Paise, b: Paise) => Math.abs(a - b) <= 1
  const sum = (amounts: readonly Paise[]) => amounts.reduce((total, one) => total + one, 0)
  const saved = sum(lines.map(({ discount_paise }) => discount_paise))
  // Free delivery isn't a discount on the pieces
  if (!coupon || coupon.kind === "free_shipping") return saved === 0
  const prices = lines.map(({ fits, gross_paise }) => (fits ? gross_paise : 0))
  if (coupon.kind === "buy_get") {
    const units = lines.flatMap(({ fits, gross_paise, quantity }) =>
      fits && gross_paise > 0 ? Array<Paise>(quantity).fill(gross_paise / quantity) : [],
    )
    const enough = units.length >= coupon.buy_quantity + coupon.get_quantity
    const free = enough ? units.sort((a, b) => a - b).slice(0, coupon.get_quantity) : []
    // Of two pieces at the same price either one can be the free one, so only the sum counts
    return near(saved, sum(free))
  }
  const total = sum(prices)
  const wanted =
    coupon.kind === "percent"
      ? prices.map((price) => percentOf(price, coupon.value_bp))
      : shareOut(Math.min(coupon.value_paise, total), prices)
  const whole = coupon.kind === "percent" ? percentOf(total, coupon.value_bp) : sum(wanted)
  return (
    near(saved, whole) &&
    lines.every(({ discount_paise }, index) => near(discount_paise, wanted[index] as Paise))
  )
}

/** Shown next to a coupon in a list. The other problems mean: it isn't for this customer or this cart. */
const WITHIN_REACH: CouponProblem["code"][] = ["below_minimum", "more_pieces", "online_only"]
export const withinReach = (problem: CouponProblem | null): boolean =>
  problem === null || WITHIN_REACH.includes(problem.code)

/** "10% off", "₹200 off", "Free delivery" or "Buy 2, get 1 free" */
export function couponLabel(coupon: Coupon): string {
  switch (coupon.kind) {
    case "percent":
      return `${percent(coupon.value_bp)} off`
    case "flat":
      return `${formatINR(coupon.value_paise)} off`
    case "free_shipping":
      return "Free delivery"
    case "buy_get":
      return `Buy ${coupon.buy_quantity}, get ${coupon.get_quantity} free`
  }
}

/** Every condition, so nobody is surprised at checkout (PRD §16) */
export function couponConditions(coupon: Coupon): string[] {
  return [
    ...(coupon.min_order_paise > 0 ? [`On orders from ${formatINR(coupon.min_order_paise)}`] : []),
    ...(coupon.category_names.length > 0 ? [`Only for: ${coupon.category_names.join(", ")}`] : []),
    ...(coupon.kind === "buy_get" ? ["The cheapest pieces are free, once per order"] : []),
    ...(coupon.kind === "free_shipping" ? ["For standard delivery"] : []),
    ...(coupon.first_order_only ? ["First order only"] : []),
    ...(coupon.online_only ? ["Only when you pay online"] : []),
    ...(coupon.per_customer_limit === null
      ? []
      : [
          coupon.per_customer_limit === 1
            ? "Once per customer"
            : `${coupon.per_customer_limit} times per customer`,
        ]),
    ...(coupon.total_limit === null ? [] : ["While uses are left"]),
    ...(coupon.ends_at ? [`Until ${formatIstDateTime(coupon.ends_at)}`] : []),
  ]
}

export type ShownCoupon = {
  code: string
  title: string
  label: string
  conditions: string[]
  /** Only when it really ends then; the only thing a countdown may use (OF-03) */
  ends_at?: Date
}
export const showCoupon = (coupon: Coupon): ShownCoupon => ({
  code: coupon.code,
  title: coupon.title,
  label: couponLabel(coupon),
  conditions: couponConditions(coupon),
  ...(coupon.ends_at ? { ends_at: coupon.ends_at } : {}),
})

export type SavingRules = {
  saving: Setting<"payment">["prepaid_saving"]
  online_payment_enabled: boolean
}

/**
 * What paying online saves on these pieces (their price after the coupon). At least ₹1 is always left to pay, because
 * an order of ₹0 can't be paid online.
 */
export function onlineSaving(piecesPaise: Paise, rules: SavingRules): Paise {
  if (!rules.online_payment_enabled) return 0
  const { saving } = rules
  const wanted =
    saving.type === "flat"
      ? saving.value_paise
      : Math.min(percentOf(piecesPaise, saving.value_bp), saving.cap_paise)
  return Math.max(Math.min(wanted, piecesPaise - 100), 0)
}

/** CO-13. Without an amount of an order: "Save 5% (up to ₹100) when you pay online". Null = no saving now. */
export function onlineSavingText(rules: SavingRules, amount?: Paise): string | null {
  const { saving } = rules
  const general =
    saving.type === "flat"
      ? formatINR(saving.value_paise)
      : `${percent(saving.value_bp)} (up to ${formatINR(saving.cap_paise)})`
  const nothing = saving.type === "flat" && saving.value_paise === 0
  if (!rules.online_payment_enabled || nothing || amount === 0) return null
  return `Save ${amount === undefined ? general : formatINR(amount)} when you pay online`
}
