/** Which ways of delivery a parcel can take, what they cost and when it arrives (Task 5.3; CO-05, CT-06). Pure. */
import type { Paise } from "../lib/money"
import type { Setting } from "../settings"
import { coversPincode } from "../settings/pincode-list"
import {
  addWorkingDays,
  istClock,
  istDay,
  nextDay,
  showDay,
  workingDayFrom,
  type Day,
} from "./dates"
import type { Serviceability } from "./serviceability"

export const DELIVERY_CODES = ["standard", "same_day"] as const
export type DeliveryCode = (typeof DELIVERY_CODES)[number]
type Rules = Setting<"shipping">

export type Parcel = {
  /** What the pieces cost after coupons. The saving for paying online doesn't count here. */
  subtotal_paise: Paise
  /** A coupon makes standard delivery free (Task 5.5) */
  free_by_coupon?: boolean
  /** True when every piece is on the shelf now */
  ready: boolean
  /** Working days until the slowest made-to-order piece is finished; 0 when none is */
  lead_days: number
}

export type DeliveryOption = {
  code: DeliveryCode
  label: string
  fee_paise: Paise
  earliest: Day
  latest: Day
  /** "Delivery by Tue, 29 Dec": always the later day, so we never promise too much */
  text: string
}

export type FreeShipping = { threshold_paise: Paise; remaining_paise: Paise; unlocked: boolean }

export function freeShipping(subtotal: Paise, rules: Rules, byCoupon = false): FreeShipping {
  const threshold = rules.free_shipping_threshold_paise
  const unlocked = byCoupon || subtotal >= threshold
  return {
    threshold_paise: threshold,
    remaining_paise: unlocked ? 0 : threshold - subtotal,
    unlocked,
  }
}

export function deliveryFee(
  code: DeliveryCode,
  subtotal: Paise,
  rules: Rules,
  byCoupon = false,
): Paise {
  if (code === "same_day") return rules.same_day_fee_paise
  return freeShipping(subtotal, rules, byCoupon).unlocked ? 0 : rules.standard_shipping_fee_paise
}

const promise = (latest: Day): string => `Delivery by ${showDay(latest)}`

export function standardDelivery(
  parcel: Parcel,
  etaDays: Serviceability["etaDays"],
  rules: Rules,
  now: Date,
): DeliveryOption {
  const { holidays } = rules
  const finished = addWorkingDays(istDay(now), parcel.lead_days, holidays)
  const after = (days: number): Day => addWorkingDays(finished, days, holidays)
  const latest = after(rules.dispatch_days_max + etaDays.max)
  return {
    code: "standard",
    label: "Standard delivery",
    fee_paise: deliveryFee("standard", parcel.subtotal_paise, rules, parcel.free_by_coupon),
    earliest: after(rules.dispatch_days_min + etaDays.min),
    latest,
    text: promise(latest),
  }
}

/** Our own delivery in Delhi NCR (decision 15): listed pincodes and pieces on the shelf only. */
export const sameDayPossible = (pincode: string | null, ready: boolean, rules: Rules): boolean =>
  ready && pincode !== null && coversPincode(rules.same_day_pincodes, pincode)

export function sameDayDelivery(parcel: Parcel, rules: Rules, now: Date): DeliveryOption {
  const today = istDay(now)
  const inTime = istClock(now) < rules.same_day_cutoff_ist
  const day = workingDayFrom(inTime ? today : nextDay(today), rules.holidays)
  const label =
    day === today ? "Same-day" : day === nextDay(today) ? "Next-day" : "Next working day"
  return {
    code: "same_day",
    label: `${label} delivery`,
    fee_paise: deliveryFee("same_day", parcel.subtotal_paise, rules),
    earliest: day,
    latest: day,
    text: promise(day),
  }
}

/** Without a pincode only standard delivery is known. Our own delivery doesn't need a courier. */
export function deliveryOptions(
  parcel: Parcel,
  pincode: string | null,
  courier: Serviceability,
  rules: Rules,
  now: Date,
): DeliveryOption[] {
  return [
    ...(courier.deliverable ? [standardDelivery(parcel, courier.etaDays, rules, now)] : []),
    ...(sameDayPossible(pincode, parcel.ready, rules) ? [sameDayDelivery(parcel, rules, now)] : []),
  ]
}
