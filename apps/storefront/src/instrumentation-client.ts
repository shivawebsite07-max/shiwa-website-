// Runs in the browser before the shop starts (Next.js instrumentation-client). Sentry is off unless configured.
import * as Sentry from "@sentry/nextjs"
import { sentryOptions } from "./sentry-options"

if (sentryOptions) Sentry.init(sentryOptions)

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
