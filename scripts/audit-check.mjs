// Dependency audit gate (Task 1.5, PRD §12). Fails on any high or critical advisory in production dependencies
// that is not in audit-allowlist.json, and on any allowlist entry past its review date.
// Run: `pnpm audit:check`. Logic is in `evaluateAudit` so it can be tested (scripts/audit-check.test.mjs).
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const BLOCKING = new Set(["high", "critical"])

/**
 * @param {{ advisories?: Record<string, { github_advisory_id: string, module_name: string, severity: string, title: string }> }} report
 *   output of `pnpm audit --prod --json`
 * @param {{ advisories: { id: string, package: string, reason: string, reviewBy: string }[] }} allowlist
 * @param {Date} today
 */
export function evaluateAudit(report, allowlist, today) {
  const allowed = new Map(allowlist.advisories.map((entry) => [entry.id, entry]))
  const todayText = today.toISOString().slice(0, 10)
  const blocking = []
  const accepted = []
  const seen = new Set()
  for (const advisory of Object.values(report.advisories ?? {})) {
    if (!BLOCKING.has(advisory.severity)) continue
    seen.add(advisory.github_advisory_id)
    const entry = allowed.get(advisory.github_advisory_id)
    if (entry && entry.package === advisory.module_name) accepted.push(advisory)
    else blocking.push(advisory)
  }
  const expired = allowlist.advisories.filter((entry) => entry.reviewBy < todayText)
  const stale = allowlist.advisories.filter((entry) => !seen.has(entry.id))
  return { blocking, accepted, expired, stale, ok: blocking.length === 0 && expired.length === 0 }
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  const allowlist = JSON.parse(readFileSync(join(root, "audit-allowlist.json"), "utf8"))
  // pnpm exits non-zero whenever it finds anything, so read its JSON instead of its exit code
  const run = spawnSync("pnpm", ["audit", "--prod", "--json"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  if (run.error || !run.stdout.trim().startsWith("{")) {
    console.error("pnpm audit did not return a report:", run.error?.message ?? run.stderr)
    process.exit(2)
  }
  const result = evaluateAudit(JSON.parse(run.stdout), allowlist, new Date())
  for (const a of result.blocking) console.error(`BLOCKING ${a.severity} ${a.module_name} ${a.github_advisory_id}: ${a.title}`)
  for (const e of result.expired) console.error(`EXPIRED allowlist entry ${e.package} ${e.id} (review by ${e.reviewBy}): review it again`)
  for (const e of result.stale) console.log(`note: allowlist entry ${e.package} ${e.id} is no longer needed; remove it`)
  console.log(`audit: ${result.blocking.length} blocking, ${result.accepted.length} accepted (audit-allowlist.json), ${result.expired.length} expired`)
  process.exit(result.ok ? 0 : 1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
