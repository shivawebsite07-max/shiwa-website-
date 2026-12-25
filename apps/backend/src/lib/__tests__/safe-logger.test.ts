import type { Logger } from "@medusajs/framework/types"
import { describe, expect, it, vi } from "vitest"

import { safeError, safeLogger } from "../safe-logger"

const STATEMENT = `insert into "cart_address" ("first_name", "address_1") values ('Asha Rani', '12, Test Road') - boom`

function fakeLogger() {
  const lines: unknown[][] = []
  const write = (...values: unknown[]) => void lines.push(values)
  const names = ["error", "warn", "info", "http", "debug", "log", "failure"]
  const base = {
    ...Object.fromEntries(names.map((name) => [name, vi.fn(write)])),
    activity: vi.fn(() => "activity_1"),
    shouldLog: () => true,
  }
  return { lines, logger: safeLogger(base as unknown as Logger) }
}

/** Everything a logger could print of these values */
const printed = (lines: unknown[][]) =>
  lines
    .flat()
    .map((x) => (x instanceof Error ? `${x.message}\n${x.stack}\n${JSON.stringify(x)}` : String(x)))
    .join("\n")

describe("safeLogger (rule 10)", () => {
  it("never prints the values of a customer, on any level", () => {
    const { lines, logger } = fakeLogger()
    const error = Object.assign(new Error(STATEMENT), { code: "22021", table: "cart_address" })
    logger.error(error)
    logger.error("Saving failed", error)
    logger.error(`Saving failed: ${error.message}`)
    logger.warn(error as unknown as string)
    logger.info("Customer with email: asha@example.com, already exists.")
    logger.http("GET /admin/customers?q=asha%40example.com")
    logger.log("error", STATEMENT)
    logger.failure("activity_1", STATEMENT)
    expect(lines).toHaveLength(8)
    expect(printed(lines)).not.toMatch(/Asha|Rani|Test Road|asha/)
    expect(printed(lines)).toContain("Error of the database (22021, cart_address)")
    expect(printed(lines)).toContain("Saving failed")
  })

  it("keeps ordinary lines, ids and return values as they are", () => {
    const { lines, logger } = fakeLogger()
    const line = "POST /store/carts/cart_01KDABCDEFGHJKMNPQRSTVWXYZ/line-items ← - (200) - 41 ms"
    logger.http(line)
    expect(lines).toEqual([[line]])
    expect(logger.activity("Starting")).toBe("activity_1")
    expect(logger.shouldLog("info")).toBe(true)
  })
})

describe("safeError", () => {
  it("keeps the places in the code, and no line of the message", () => {
    const error = new Error("insert into x values ('Asha\n    at 12, Test Road')")
    const safe = safeError(error)
    expect(safe.stack).toMatch(/safe-logger\.test\.ts:\d+:\d+/)
    expect(safe.stack).not.toMatch(/Asha|Test Road/)
  })

  it("names the cause, without its values", () => {
    const error = Object.assign(new Error("fetch failed"), { cause: new Error("ECONNREFUSED") })
    expect(safeError(error).message).toBe("Error: fetch failed (cause: Error: ECONNREFUSED)")
    const other = Object.assign(new Error("Saving failed"), { cause: new Error(STATEMENT) })
    expect(safeError(other).message).toBe(
      "Error: Saving failed (cause: Error of the database (no code))",
    )
  })
})
