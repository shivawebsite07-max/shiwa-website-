import type { Logger } from "@medusajs/framework/types"

import { errorNote } from "./error-note"
import { scrubLogText, scrubValue } from "./scrub"

/** A line of a stack that names a place in the code. Lines of the message itself, which may hold an address, are left out */
const CODE_LINE = /^\s+at .*:\d+:\d+\)?$/

const isError = (value: object): value is Error => "message" in value && "stack" in value

/** The same error for the log: what went wrong and where in the code, without a customer's data. */
export function safeError(error: Error): Error {
  const { cause } = error as { cause?: unknown }
  const safe = new Error(errorNote(error) + (cause ? ` (cause: ${errorNote(cause)})` : ""))
  const places = String(error.stack ?? "")
    .split("\n")
    .filter((line) => CODE_LINE.test(line))
  safe.stack = [safe.message, ...places].join("\n")
  return safe
}

function clean(value: unknown): unknown {
  if (typeof value === "string") return scrubLogText(value)
  if (typeof value !== "object" || value === null) return value
  return isError(value) ? safeError(value) : scrubValue(value)
}

const WRITING = [
  "error",
  "warn",
  "info",
  "http",
  "verbose",
  "debug",
  "silly",
  "log",
  "activity",
  "progress",
  "success",
  "failure",
] as const

/**
 * Medusa's logger with a filter in front (rule 10, ADR 0006). Medusa itself writes whole errors into the log, and an error of
 * the database repeats the statement with name, email and street. Used for everything, because medusa-config.ts gives it to Medusa.
 */
export function safeLogger(logger: Logger): Logger {
  const safe = Object.create(logger) as Logger
  for (const name of WRITING) {
    const write = (...values: unknown[]) =>
      (logger[name] as (...args: unknown[]) => unknown)(...values.map(clean))
    Object.assign(safe, { [name]: write })
  }
  return safe
}
