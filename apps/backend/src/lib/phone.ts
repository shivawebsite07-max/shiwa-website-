/**
 * Indian mobile numbers, the same everywhere. Copied byte for byte to apps/backend/src/lib/phone.ts (a test compares
 * them): change this one, then copy it.
 */

/** "+919812345610" → "98******10": the only form of a phone number that logs and alerts may hold (rule 10). */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-10)
  return digits.length === 10 ? `${digits.slice(0, 2)}******${digits.slice(-2)}` : "***"
}

/**
 * Reads an Indian mobile number the way people type it ("98123 45610", "+91-9812345610", "09812345610") and gives
 * +91 and 10 digits, or null. Login codes go to Indian mobiles only (PRD §12).
 */
export function parseIndianMobile(typed: string): string | null {
  const text = typed.trim()
  if (!/^[\d\s().+-]+$/.test(text)) return null
  const match = /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(text.replace(/[^\d+]/g, ""))
  return match ? `+91${match[1]}` : null
}
