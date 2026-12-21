import { setupServer } from "msw/node"

/**
 * Fake external services for tests (msw 3). Unit tests start with no handlers, and any real network call
 * fails the test (`onUnhandledFrame: "error"`, set in tests/setup/msw.ts), so a test can never reach
 * Razorpay, Shiprocket or Meta by accident. Add handlers per test with `mswServer.use(http.post(...))`.
 */
export const mswServer = setupServer()
