/** Lists of pincodes in settings: single ones ("110001") and ranges ("122001-122018"), both ends included. */
import { z } from "@medusajs/framework/zod"

const ENTRY = /^([1-9]\d{5})(?:-([1-9]\d{5}))?$/

export const pincodeList = z
  .array(
    z.string().refine((entry) => {
      const [, from, to] = ENTRY.exec(entry) ?? []
      return from !== undefined && (to === undefined || from <= to)
    }, "must be a pincode (110001) or a range (122001-122018)"),
  )
  .max(5000)
  .default([])

/** Six digits each, so comparing them as text is comparing them as numbers. */
export function coversPincode(list: readonly string[], pincode: string): boolean {
  if (!/^[1-9]\d{5}$/.test(pincode)) return false
  return list.some((entry) => {
    const [from = "", to = from] = entry.split("-")
    return from <= pincode && pincode <= to
  })
}
