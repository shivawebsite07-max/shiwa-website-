// Sentry settings shared by the browser, server and edge set-up files (Task 2A.5). The rules and tests are
// in packages/shared/src/sentry-config.ts. The NEXT_PUBLIC_ values are written into the build by Next.js.
import type { ExhaustiveDataCollection } from "@sentry/nextjs"
import { SENTRY_DATA_COLLECTION, sentryBaseOptions } from "@shiva/shared"

// The type-check fails if a Sentry update adds a data category we haven't decided on
SENTRY_DATA_COLLECTION satisfies ExhaustiveDataCollection

export const sentryOptions = sentryBaseOptions({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  appEnv: process.env.NEXT_PUBLIC_APP_ENV,
  enabled: process.env.NEXT_PUBLIC_SENTRY_ENABLED,
  release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
  tracesSampleRate: process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
})
