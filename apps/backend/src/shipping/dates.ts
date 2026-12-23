/**
 * Delivery days in India (Task 5.3; CO-05, PD-09, docs/adr/0020). A day is text such as "2026-12-23", always in Indian
 * time, so nothing here depends on the time zone of the server. Pure.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000 // India has no summer time
const DAY_MS = 24 * 60 * 60 * 1000
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")

export type Day = string

const inIndia = (now: Date): string => new Date(now.getTime() + IST_OFFSET_MS).toISOString()
export const istDay = (now: Date): Day => inIndia(now).slice(0, 10)
/** "13:05" */
export const istClock = (now: Date): string => inIndia(now).slice(11, 16)

const asDate = (day: Day): Date => new Date(`${day}T00:00:00Z`)
export const nextDay = (day: Day): Day =>
  new Date(asDate(day).getTime() + DAY_MS).toISOString().slice(0, 10)

/** Holidays are "2027-10-29" (that day only) or "01-26" (every year). */
export function isWorkingDay(day: Day, holidays: readonly string[]): boolean {
  if (asDate(day).getUTCDay() === 0) return false
  return !holidays.includes(day) && !holidays.includes(day.slice(5))
}

/** The day itself if people work on it, otherwise the next one. */
export function workingDayFrom(day: Day, holidays: readonly string[]): Day {
  let found = day
  while (!isWorkingDay(found, holidays)) found = nextDay(found)
  return found
}

/** `count` working days after `day`. The day itself never counts. */
export function addWorkingDays(day: Day, count: number, holidays: readonly string[]): Day {
  let found = day
  for (let i = 0; i < count; i++) found = workingDayFrom(nextDay(found), holidays)
  return found
}

/** "Tue, 23 Dec" */
export function showDay(day: Day): string {
  const date = asDate(day)
  return `${WEEKDAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
}
