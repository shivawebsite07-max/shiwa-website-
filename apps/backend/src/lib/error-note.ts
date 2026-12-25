import { scrubText } from "./scrub"

/** The database's own code for an error: five letters or digits, such as 23505 */
const SQLSTATE = /^[0-9A-Z]{5}$/
const WORD = /^[\w-]{1,80}$/
/** The database driver puts the whole statement into the text of its errors, with every value: names, addresses, phone numbers */
const HAS_SQL =
  /\b(insert\s+into|delete\s+from|update\s+\S+\s+set|select\s[\s\S]*\sfrom)\b|\bvalues\s*\(/i

/**
 * What went wrong, for the log and for our own tables (rule 10). An error of the database is named by its code, table and rule, never by its text.
 * A sentence of one of our own triggers is kept: it has no values of a customer in it.
 */
export function errorNote(error: unknown): string {
  const { name, message, code, table, constraint } = (error ?? {}) as Record<string, unknown>
  const kind = typeof name === "string" && WORD.test(name) ? name : "Error"
  const text = typeof message === "string" ? message : typeof error === "string" ? error : ""
  const state = typeof code === "string" && SQLSTATE.test(code) ? code : undefined
  if (state === undefined && !HAS_SQL.test(text)) {
    return scrubText(text ? `${kind}: ${text}` : kind).slice(0, 300)
  }
  const facts = [state, table, constraint].filter(
    (one): one is string => typeof one === "string" && WORD.test(one),
  )
  // P0001: "raise exception". The driver writes "<statement> - <text of the database>"
  const own = state === "P0001" ? (text.split(" - ").at(-1) ?? "") : ""
  const said = own && !HAS_SQL.test(own) ? `: ${scrubText(own).slice(0, 200)}` : ""
  return `${kind} of the database (${facts.join(", ") || "no code"})${said}`
}
