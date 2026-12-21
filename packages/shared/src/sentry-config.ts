/**
 * Sentry settings for the storefront (browser, Node server and edge runtime), Task 2A.5, CLAUDE.md rule 10.
 * The backend has the same rules in apps/backend/src/lib/sentry.ts.
 *
 * - Off unless NEXT_PUBLIC_SENTRY_DSN is set, and off on a laptop (development) unless
 *   NEXT_PUBLIC_SENTRY_ENABLED=true.
 * - environment = NEXT_PUBLIC_APP_ENV, release = NEXT_PUBLIC_SENTRY_RELEASE (the git commit).
 * - Nothing personal is collected automatically, and every event and breadcrumb is scrubbed before sending.
 * - A bad setting switches Sentry off instead of breaking the shop for customers.
 *
 * No Sentry import here (this package stays dependency-free); the storefront passes the result to
 * Sentry.init() and its type-check confirms the option names. Names checked in @sentry/core 11.28.0.
 */

import { scrubSentryEvent } from "./scrub"

export type SentrySettings = {
  dsn?: string
  appEnv?: string
  enabled?: string
  release?: string
  tracesSampleRate?: string
}

/** Every automatic data category off. The storefront checks this against Sentry's ExhaustiveDataCollection. */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
}

const DSN_PATTERN = /^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+(?::\d+)?\/\d+$/
const RELEASE_PATTERN = /^[A-Za-z0-9._@+-]{1,200}$/
const ENVIRONMENTS = ["development", "staging", "production"] as const

export function sentryBaseOptions(settings: SentrySettings) {
  const dsn = settings.dsn?.trim()
  if (!dsn || !DSN_PATTERN.test(dsn)) return null

  const requested = settings.appEnv?.trim().toLowerCase()
  const environment = ENVIRONMENTS.find((name) => name === requested) ?? "development"
  if (environment === "development" && settings.enabled?.trim().toLowerCase() !== "true")
    return null

  const release = settings.release?.trim()
  const rate = Number(settings.tracesSampleRate?.trim() || "0")

  return {
    dsn,
    environment,
    release: release && RELEASE_PATTERN.test(release) ? release : undefined,
    sampleRate: 1,
    tracesSampleRate: Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0,
    maxBreadcrumbs: 50,
    dataCollection: SENTRY_DATA_COLLECTION,
    beforeSend: <T extends object>(event: T): T => scrubSentryEvent(event),
    beforeBreadcrumb: <T extends object>(breadcrumb: T): T => scrubSentryEvent(breadcrumb),
  }
}
