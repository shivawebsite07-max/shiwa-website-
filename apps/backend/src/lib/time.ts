/**
 * Dates and times shown to people (CLAUDE.md rule 12): stored in UTC, shown in IST (Asia/Kolkata), written like
 * "23 Dec 2026, 14:05 IST". Shared by owner alerts, test scripts and, later, messages and invoices.
 */

export const DISPLAY_TIME_ZONE = "Asia/Kolkata"

const DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
})
const TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: DISPLAY_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

/** "23 Dec 2026" in IST. */
export function formatIstDate(date: Date): string {
  return DATE.format(date)
}

const CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: DISPLAY_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
})

/** "9:42 pm", for messages to customers */
export function formatIstTime(date: Date): string {
  return CLOCK.format(date).replace(/\s/g, " ").toLowerCase()
}

/** "23 Dec 2026, 14:05 IST". */
export function formatIstDateTime(date: Date): string {
  return `${DATE.format(date)}, ${TIME.format(date)} IST`
}
