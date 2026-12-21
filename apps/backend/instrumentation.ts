// Medusa calls register() once at start-up, before it loads the app (medusa start / medusa develop).
// We use it to switch on Sentry error tracking when it is configured (Task 2A.5). See src/lib/sentry.ts.
import * as Sentry from "@sentry/node"
import { sentryOptions } from "./src/lib/sentry"

export function register() {
  const options = sentryOptions(process.env)
  if (options) Sentry.init(options)
}
