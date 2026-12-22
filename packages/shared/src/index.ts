/**
 * Shared by the storefront and the backend. Keep this package free of runtime dependencies
 * other than Zod, and free of anything secret: the storefront bundle ships it to browsers.
 */

/** The store sells in Indian rupees only (decision 16: India only at launch). */
export const STORE_CURRENCY = "inr" as const

/** The only country we ship to at launch (decision 16). ISO 3166-1 alpha-2, lower case as Medusa uses it. */
export const STORE_COUNTRY = "in" as const

/** Display time zone (CLAUDE.md rule 12). Store UTC, show IST. */
export const DISPLAY_TIME_ZONE = "Asia/Kolkata" as const
export { DEFAULT_BACKEND_URL, resolveBackendUrl } from "./backend-url"
export { FILTERED, isSensitiveKey, scrubSentryEvent, scrubText, scrubValue } from "./scrub"
export { SENTRY_DATA_COLLECTION, sentryBaseOptions, type SentrySettings } from "./sentry-config"
export * from "./catalogue"
export * from "./phone"
export * from "./address"
