/** "+919812345610" → "98******10": the only form of a phone number that logs and alerts may hold (rule 10). */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-10)
  return digits.length === 10 ? `${digits.slice(0, 2)}******${digits.slice(-2)}` : "***"
}
