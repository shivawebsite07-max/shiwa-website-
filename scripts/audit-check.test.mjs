import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluateAudit } from "./audit-check.mjs"

const advisory = (id, module_name, severity) => ({ github_advisory_id: id, module_name, severity, title: "t" })
const report = {
  advisories: {
    1: advisory("GHSA-high", "tar", "high"),
    2: advisory("GHSA-crit", "lodash", "critical"),
    3: advisory("GHSA-mod", "qs", "moderate"),
  },
}
const today = new Date("2026-12-21T00:00:00Z")
const entry = (id, pkg, reviewBy = "2027-03-21") => ({ id, package: pkg, reason: "r", reviewBy })

test("blocks high and critical advisories that are not allowlisted, ignores moderate", () => {
  const r = evaluateAudit(report, { advisories: [] }, today)
  assert.deepEqual(r.blocking.map((a) => a.github_advisory_id), ["GHSA-high", "GHSA-crit"])
  assert.equal(r.ok, false)
})

test("passes when every blocking advisory is allowlisted and in date", () => {
  const r = evaluateAudit(report, { advisories: [entry("GHSA-high", "tar"), entry("GHSA-crit", "lodash")] }, today)
  assert.equal(r.ok, true)
  assert.equal(r.accepted.length, 2)
})

test("an allowlist entry for another package does not count", () => {
  const r = evaluateAudit(report, { advisories: [entry("GHSA-high", "not-tar"), entry("GHSA-crit", "lodash")] }, today)
  assert.deepEqual(r.blocking.map((a) => a.github_advisory_id), ["GHSA-high"])
})

test("an entry past its review date fails the check, even if the advisory is gone", () => {
  const r = evaluateAudit({ advisories: {} }, { advisories: [entry("GHSA-old", "tar", "2026-12-20")] }, today)
  assert.equal(r.ok, false)
  assert.equal(r.expired.length, 1)
  assert.equal(r.stale.length, 1)
})

test("an entry reviewed today is still valid", () => {
  const r = evaluateAudit({ advisories: { 1: advisory("GHSA-high", "tar", "high") } }, { advisories: [entry("GHSA-high", "tar", "2026-12-21")] }, today)
  assert.equal(r.ok, true)
})

test("an empty report passes", () => {
  assert.equal(evaluateAudit({}, { advisories: [] }, today).ok, true)
})
