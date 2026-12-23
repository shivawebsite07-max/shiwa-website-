/** Days without deliveries, besides Sundays: "2027-10-29" for one day, "01-26" for the same day every year. */
import { z } from "@medusajs/framework/zod"

function isDay(entry: string): boolean {
  if (!/^(\d{4}-)?\d{2}-\d{2}$/.test(entry)) return false
  // 2028 is a leap year, so 29 February is allowed for "every year"
  const day = entry.length === 5 ? `2028-${entry}` : entry
  const date = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day)
}

export const holidayList = z
  .array(z.string().refine(isDay, "must be a day such as 26 Jan or 29 Oct 2027"))
  .max(60)
  // The three national holidays (docs/decisions.md Part 3)
  .default(["01-26", "08-15", "10-02"])
