import { isEmpty } from "./isEmpty"

type ConvertToLocaleParams = {
  amount: number
  currency_code: string
  minimumFractionDigits?: number
  maximumFractionDigits?: number
  locale?: string
}

export const convertToLocale = ({
  amount,
  currency_code,
  // "₹3,499", and "₹3,499.50" only when there are paise
  minimumFractionDigits = Math.round(amount * 100) % 100 === 0 ? 0 : 2,
  maximumFractionDigits = 2,
  locale = "en-IN",
}: ConvertToLocaleParams) => {
  return currency_code && !isEmpty(currency_code)
    ? new Intl.NumberFormat(locale, {
        style: "currency",
        currency: currency_code,
        minimumFractionDigits,
        maximumFractionDigits,
      }).format(amount)
    : amount.toString()
}

/** Whole paise, as our own backend sends them, for showing only: 249750 → "₹2,497.50", 9900 → "₹99" */
export const showPaise = (paise: number): string =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(paise / 100)
