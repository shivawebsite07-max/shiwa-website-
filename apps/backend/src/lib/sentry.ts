/**
 * Error tracking with Sentry (Task 2A.5, PRD §12 "Monitoring", CLAUDE.md rule 10).
 *
 * - Off on a laptop (APP_ENV=development) unless SENTRY_ENABLED=true, and off everywhere without SENTRY_DSN.
 * - environment = APP_ENV (development / staging / production); release = the git commit (SENTRY_RELEASE, or
 *   GIT_SHA), so an error points at the exact code that was running.
 * - Privacy first: every automatic data category is switched off (no user info, cookies, headers, bodies,
 *   query strings, database values or local variables), and every event and breadcrumb goes through
 *   scrubSentryEvent() before it leaves the server.
 * - Only server errors (HTTP 500 and up) are reported. A wrong password or an unknown product id is not a bug.
 *
 * Option names were checked in the installed @sentry/node 11.28.0 and @sentry/core 11.28.0 type files
 * (NodeOptions, DataCollection, ExhaustiveDataCollection) on 21 Dec 2026 (CLAUDE.md rule 14).
 */

import type { ErrorEvent, ExhaustiveDataCollection, NodeOptions } from "@sentry/node"
import { appEnv } from "./live-key-guard"
import { booleanEnv, EnvError, type Env } from "./env"
import { scrubSentryEvent } from "./scrub"

/** Nothing is collected automatically. `satisfies` makes the build fail when an SDK update adds a category. */
export const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection

const DSN_PATTERN = /^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+(?::\d+)?\/\d+$/
const RELEASE_PATTERN = /^[A-Za-z0-9._@+-]{1,200}$/

function sampleRate(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new EnvError(`${name} must be a number from 0 to 1. See .env.example.`)
  }
  return value
}

/** The Sentry settings for this process, or null when Sentry stays off. Throws EnvError on a bad setting. */
export function sentryOptions(env: Env): NodeOptions | null {
  const dsn = env.SENTRY_DSN?.trim()
  if (!dsn) return null
  // The DSN itself is not secret (it only allows sending events), but never echo it: it identifies the project
  if (!DSN_PATTERN.test(dsn)) {
    throw new EnvError(
      "SENTRY_DSN does not look like a Sentry DSN (https://<key>@<host>/<project id>).",
    )
  }
  const environment = appEnv(env)
  if (environment === "development" && !booleanEnv(env, "SENTRY_ENABLED", false)) return null

  const release = (env.SENTRY_RELEASE ?? env.GIT_SHA)?.trim() || undefined
  if (release && !RELEASE_PATTERN.test(release)) {
    throw new EnvError("SENTRY_RELEASE (or GIT_SHA) may only contain letters, digits and . _ @ + -")
  }

  return {
    dsn,
    environment,
    release,
    sampleRate: 1,
    // Performance tracing is off by default: the free plan's quota is kept for errors
    tracesSampleRate: sampleRate(env, "SENTRY_TRACES_SAMPLE_RATE", 0),
    maxBreadcrumbs: 50,
    dataCollection: DATA_COLLECTION,
    beforeSend: (event: ErrorEvent) => scrubSentryEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubSentryEvent(breadcrumb),
  }
}

export type CaptureFn = (error: unknown, context: { tags: Record<string, string> }) => unknown

/**
 * Reports an error that reached Medusa's error handler, if it will turn into a 5xx answer. Tags carry only the
 * method and the route pattern (no ids, no query string).
 */
export function reportRequestError(
  error: unknown,
  statusCode: number,
  request: { method?: string; route?: { path?: unknown } },
  capture: CaptureFn,
): boolean {
  if (statusCode < 500) return false
  const route = typeof request.route?.path === "string" ? request.route.path : "unknown"
  capture(error, { tags: { method: request.method ?? "unknown", route } })
  return true
}
