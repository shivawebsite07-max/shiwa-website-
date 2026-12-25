/**
 * The test page for payments, /dev/checkout-harness (Task 6.9; docs/adr/0031). It is there only with DEV_HARNESS=true, on a developer's
 * computer and on staging. A build or start of the real shop with it stops: next.config.js calls `assertNoHarnessInProduction`.
 */
function whereAmI(env) {
  const named = (env.NEXT_PUBLIC_APP_ENV || "").trim().toLowerCase()
  // Not named: a build counts as the real shop, so forgetting the setting never opens the page
  return named || (env.NODE_ENV === "production" ? "production" : "development")
}

const wanted = (env) => (env.DEV_HARNESS || "").trim() === "true"

/** @param {Record<string, string | undefined>} env */
function harnessOn(env) {
  return wanted(env) && ["development", "staging"].includes(whereAmI(env))
}

/** @param {Record<string, string | undefined>} env */
function assertNoHarnessInProduction(env) {
  if (wanted(env) && !harnessOn(env)) {
    throw new Error(
      `DEV_HARNESS=true is not allowed here (NEXT_PUBLIC_APP_ENV is "${whereAmI(env)}"). The test page is only for development and staging.`,
    )
  }
}

module.exports = { harnessOn, assertNoHarnessInProduction }
