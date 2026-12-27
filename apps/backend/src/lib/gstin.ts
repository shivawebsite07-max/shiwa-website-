/**
 * India's GST number (Task 8.1; PRD §20): two digits for the state, the PAN, a digit, "Z" and a check digit. The check digit finds a mistyped
 * number; whether it is registered only the GST portal knows.
 */
import { isStateCode } from "./gst-states"

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
const FORM = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

/** The last character that belongs to the first 14 */
export function gstinCheckDigit(first14: string): string {
  const sum = [...first14].reduce((total, letter, at) => {
    const product = DIGITS.indexOf(letter) * (at % 2 === 0 ? 1 : 2)
    return total + Math.floor(product / 36) + (product % 36)
  }, 0)
  return DIGITS[(36 - (sum % 36)) % 36] as string
}

export const isGstin = (text: string): boolean =>
  FORM.test(text) &&
  isStateCode(text.slice(0, 2)) &&
  gstinCheckDigit(text.slice(0, 14)) === text[14]
