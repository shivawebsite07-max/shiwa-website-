import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

import { keptUntil } from "../../invoicing/keep"
import { RETENTION_RULES } from "../retention"

const project = (file: string) =>
  readFileSync(join(__dirname, "../../../../../", file), "utf8").replace(/\r/g, "")

it("PRD §19: the owner's page names every rule, and no rule that doesn't exist", () => {
  const page = project("docs/privacy/retention.md")
  const named = [...page.matchAll(/^\|.*\| `([a-z_]+)` \|$/gm)].map(([, name]) => name)
  expect(named.sort()).toEqual(RETENTION_RULES.map(({ name }) => name).sort())
})

it("PRD §20: the server keeps its logs for at least a year", () => {
  const settings = project("infra/server/journald-shiva-jewel.conf")
  const days = Number(/^MaxRetentionSec=(\d+)day$/m.exec(settings)?.[1])
  expect(settings).toMatch(/^MaxFileSec=1week$/m)
  expect(days - 7).toBeGreaterThanOrEqual(365)
  expect(days).toBeLessThan(400)
})

it("GST law: documents stay for 72 months from the due date of the year's return", () => {
  // The return for April 2026 to March 2027 is due on 31 December 2027
  expect(keptUntil("26-27")).toBe("2033-12-31")
  expect(keptUntil("29-30")).toBe("2036-12-31")
  expect(() => keptUntil("2026")).toThrow("no financial year")
})
