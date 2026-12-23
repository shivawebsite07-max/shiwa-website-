/** What the Coupons page sends, from what was typed (Task 5.5). Tested in __tests__/coupon-form.test.ts. */
import { readPercent, readRupees } from "./settings-form"

export const KINDS = {
  percent: "Percentage off",
  flat: "Fixed amount off",
  free_shipping: "Free delivery",
  buy_get: "Buy some, get some free",
} as const
export type Kind = keyof typeof KINDS

export type CouponTexts = {
  code: string
  title: string
  kind: Kind
  percent: string
  amount: string
  buy: string
  get: string
  minimum: string
  perCustomer: string
  total: string
  starts: string
  ends: string
  firstOrder: boolean
  onlineOnly: boolean
  listed: boolean
  categories: string[]
}

export const EMPTY: CouponTexts = {
  code: "",
  title: "",
  kind: "percent",
  percent: "",
  amount: "",
  buy: "2",
  get: "1",
  minimum: "",
  perCustomer: "1",
  total: "",
  starts: "",
  ends: "",
  firstOrder: false,
  onlineOnly: false,
  listed: false,
  categories: [],
}

export function readCount(text: string, label: string): number {
  if (!/^\s*[1-9]\d{0,5}\s*$/.test(text))
    throw new Error(`${label}: type a whole number, such as 1.`)
  return Number(text)
}

/** The browser's "2026-12-31T23:59" is a time in India, wherever the computer is. */
export const readIst = (text: string): string | null => (text ? `${text}:00+05:30` : null)

const offerOf = (texts: CouponTexts) => {
  switch (texts.kind) {
    case "percent":
      return { kind: texts.kind, value_bp: readPercent(texts.percent, "Percentage off") }
    case "flat":
      return { kind: texts.kind, value_paise: readRupees(texts.amount, "Amount off") }
    case "free_shipping":
      return { kind: texts.kind }
    case "buy_get":
      return {
        kind: texts.kind,
        buy_quantity: readCount(texts.buy, "Pieces to buy"),
        get_quantity: readCount(texts.get, "Free pieces"),
      }
  }
}

export const toCoupon = (texts: CouponTexts) => ({
  code: texts.code,
  title: texts.title,
  offer: offerOf(texts),
  min_order_paise: texts.minimum.trim() ? readRupees(texts.minimum, "Minimum order") : 0,
  per_customer_limit: texts.perCustomer.trim()
    ? readCount(texts.perCustomer, "Uses per customer")
    : null,
  total_limit: texts.total.trim() ? readCount(texts.total, "Uses in total") : null,
  first_order_only: texts.firstOrder,
  online_only: texts.onlineOnly,
  listed: texts.listed,
  starts_at: readIst(texts.starts),
  ends_at: readIst(texts.ends),
  category_ids: texts.kind === "free_shipping" ? [] : texts.categories,
})
