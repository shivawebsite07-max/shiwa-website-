/**
 * Live-key guard (Task 2A.4, decision 4, CLAUDE.md rule 11: test keys locally and on staging, live keys only
 * on production).
 *
 * The backend calls assertNoLiveKeys() before it starts. On a laptop (APP_ENV=development) or on staging, any
 * setting that looks like a live payment key stops the start with a clear message. The message names the
 * setting, never its value.
 *
 * Key formats (CLAUDE.md rule 14). The official pages could not be opened from the build machine on
 * 21 Dec 2026, so these come from search excerpts of the providers' own documentation:
 *  - Razorpay (razorpay.com/docs, API keys / quickstart): test key ids start with "rzp_test_", live ones with
 *    "rzp_live_".
 *  - Cashfree (cashfree.com/docs, quickstart guide): sandbox App ID / Secret Key start with "TEST", production
 *    ones with "PROD". TODO(Task 16.4): confirm on the Cashfree dashboard.
 * The guard fails closed: outside production, a Razorpay key id must look like a test key, and a Cashfree App
 * ID must start with "TEST". An unknown format is refused rather than trusted.
 *
 * Shiprocket, Meta WhatsApp Cloud API, SMTP and Telegram have no test/live key format to check: Shiprocket
 * has no sandbox, and Meta uses its test phone number. Their safety comes from using separate dev accounts or
 * numbers (see infra/cloudflare/README-2A.md).
 */

import { EnvError, type Env } from "./env"

export const APP_ENVS = ["development", "staging", "production"] as const
export type AppEnv = (typeof APP_ENVS)[number]

/**
 * Which copy of the shop this is. Defaults to "development". A process started with NODE_ENV=production must
 * say APP_ENV explicitly, so staging and production are never confused.
 */
export function appEnv(env: Env): AppEnv {
  const value = env.APP_ENV?.trim().toLowerCase()
  if (!value) {
    if (env.NODE_ENV === "production") {
      throw new EnvError(
        'APP_ENV must be set to "staging" or "production" when NODE_ENV=production. See .env.example.',
      )
    }
    return "development"
  }
  if (!(APP_ENVS as readonly string[]).includes(value)) {
    throw new EnvError(`APP_ENV must be one of ${APP_ENVS.join(", ")} (got "${value}").`)
  }
  return value as AppEnv
}

/** Text found inside a live key or setting of one of our providers, in any setting at all. */
const LIVE_MARKERS: readonly { marker: string; provider: string }[] = [
  { marker: "rzp_live_", provider: "Razorpay" },
]

/** Settings that must look like test values outside production, when they are set. */
const TEST_ONLY_SETTINGS: readonly {
  name: string
  provider: string
  isTestValue: (value: string) => boolean
}[] = [
  { name: "RAZORPAY_KEY_ID", provider: "Razorpay", isTestValue: (v) => v.startsWith("rzp_test_") },
  {
    name: "NEXT_PUBLIC_RAZORPAY_KEY_ID",
    provider: "Razorpay",
    isTestValue: (v) => v.startsWith("rzp_test_"),
  },
  { name: "CASHFREE_APP_ID", provider: "Cashfree", isTestValue: (v) => v.startsWith("TEST") },
  {
    name: "CASHFREE_ENV",
    provider: "Cashfree",
    isTestValue: (v) => v.toUpperCase() === "SANDBOX",
  },
]

export type LiveKeyProblem = { setting: string; provider: string }

/** Lists every setting that looks live. Pure: reads only the given env, returns names, never values. */
export function findLiveKeys(env: Env): LiveKeyProblem[] {
  const problems: LiveKeyProblem[] = []
  const seen = new Set<string>()
  const add = (setting: string, provider: string) => {
    if (!seen.has(setting)) {
      seen.add(setting)
      problems.push({ setting, provider })
    }
  }

  for (const rule of TEST_ONLY_SETTINGS) {
    const value = env[rule.name]?.trim()
    if (value && !rule.isTestValue(value)) add(rule.name, rule.provider)
  }
  for (const [name, raw] of Object.entries(env)) {
    const value = raw?.toLowerCase()
    if (!value) continue
    for (const { marker, provider } of LIVE_MARKERS) {
      if (value.includes(marker)) add(name, provider)
    }
  }
  return problems.sort((a, b) => a.setting.localeCompare(b.setting))
}

/** The test page for payments (docs/adr/0031) must never be switched on in the real shop. */
export function assertNoTestPage(env: Env): void {
  if (env.DEV_HARNESS?.trim() === "true" && appEnv(env) === "production") {
    throw new EnvError(
      "Refusing to start: DEV_HARNESS=true in production. The test page is only for a developer's computer and staging.",
    )
  }
}

/** Without real storage, photos of customers and of our parcels would lie in a folder of the server that no backup knows. */
export function assertRealStorage(env: Env): void {
  if (appEnv(env) === "production" && env.FILE_STORAGE?.trim() !== "s3") {
    throw new EnvError(
      "Refusing to start: production needs FILE_STORAGE=s3. A folder on the computer is only for development.",
    )
  }
}

/**
 * Stops the start of a development or staging backend that has any live key configured.
 * Production is not checked here (live keys belong there).
 */
export function assertNoLiveKeys(env: Env): void {
  const where = appEnv(env)
  if (where === "production") return
  const problems = findLiveKeys(env)
  if (problems.length === 0) return
  const list = problems.map((p) => `${p.setting} (${p.provider})`).join(", ")
  throw new EnvError(
    `Refusing to start: APP_ENV is "${where}" but these settings look like LIVE keys: ${list}. ` +
      `Use test keys outside production (CLAUDE.md rule 11). Live keys belong only on the production server.`,
  )
}
