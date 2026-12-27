/** Sheets that Excel opens as they are meant (Tasks 7.1 and 8.2) */

/** Excel would run a text that starts like this as a formula */
export const csvText = (text: string | null): string => {
  const safe = /^[=+\-@\t\r]/.test(text ?? "") ? `'${text}` : (text ?? "")
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
/** The lines are finished: every text has gone through `csvText`. The mark at the start tells Excel that the file is UTF-8 */
export const csvFile = (lines: readonly string[]): string => `\uFEFF${lines.join("\r\n")}\r\n`
