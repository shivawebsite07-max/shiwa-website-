// Runs once when the storefront server starts (Next.js instrumentation). Sentry is off unless configured.
import * as Sentry from "@sentry/nextjs"
import { sentryOptions } from "./sentry-options"

export function register() {
  if (sentryOptions) Sentry.init(sentryOptions)
}

// Server errors in pages, layouts and route handlers
export const onRequestError = Sentry.captureRequestError
