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

/** The same limits as `newCouponSchema` on the server, in the words of the page */
export function readCount(text: string, label: string, most = 999_999): number {
  if (!/^\s*[1-9]\d{0,5}\s*$/.test(text))
    throw new Error(`${label}: type a whole number, such as 1.`)
  if (Number(text) > most) throw new Error(`${label}: at most ${most}.`)
  return Number(text)
}
const MOST_PIECES = 20

function readShare(text: string): number {
  const share = readPercent(text, "Percentage off")
  if (share < 100 || share > 9000) throw new Error("Percentage off: from 1 to 90.")
  return share
}
function readAmount(text: string, label: string, least: number): number {
  const paise = readRupees(text, label)
  if (paise < least) throw new Error(`${label}: at least ₹${least / 100}.`)
  if (paise > 10_00_000_00) throw new Error(`${label}: at most ₹10,00,000.`)
  return paise
}
function readCode(text: string): string {
  if (!/^[a-z0-9]{3,20}$/i.test(text.trim()))
    throw new Error("Code: 3 to 20 letters and digits, without spaces.")
  return text.trim()
}
function readTitle(text: string): string {
  const length = text.trim().length
  if (length < 3 || length > 80) throw new Error("Name customers see: 3 to 80 letters.")
  return text.trim()
}

/** The browser's "2026-12-31T23:59" is a time in India, wherever the computer is. */
export const readIst = (text: string): string | null => (text ? `${text}:00+05:30` : null)

const offerOf = (texts: CouponTexts) => {
  switch (texts.kind) {
    case "percent":
      return { kind: texts.kind, value_bp: readShare(texts.percent) }
    case "flat":
      return { kind: texts.kind, value_paise: readAmount(texts.amount, "Amount off", 100) }
    case "free_shipping":
      return { kind: texts.kind }
    case "buy_get":
      return {
        kind: texts.kind,
        buy_quantity: readCount(texts.buy, "Pieces to buy", MOST_PIECES),
        get_quantity: readCount(texts.get, "Free pieces", MOST_PIECES),
      }
  }
}

export const toCoupon = (texts: CouponTexts) => ({
  code: readCode(texts.code),
  title: readTitle(texts.title),
  offer: offerOf(texts),
  min_order_paise: texts.minimum.trim() ? readAmount(texts.minimum, "Minimum order", 0) : 0,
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
