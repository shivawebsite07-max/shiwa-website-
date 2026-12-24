// The test page for payments must never be in the real shop (Task 6.9; docs/adr/0031): a real `next build` with it switched on fails.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const STOREFRONT = join(fileURLToPath(new URL("..", import.meta.url)), "apps", "storefront")
const { harnessOn, assertNoHarnessInProduction } = createRequire(import.meta.url)(
  join(STOREFRONT, "dev-harness.js"),
)

test("the page is there only when asked for, on a developer's computer or on staging", () => {
  const on = { DEV_HARNESS: "true" }
  assert.equal(harnessOn({}), false)
  assert.equal(harnessOn({ DEV_HARNESS: "false" }), false)
  assert.equal(harnessOn(on), true)
  assert.equal(harnessOn({ ...on, NEXT_PUBLIC_APP_ENV: "staging", NODE_ENV: "production" }), true)
  for (const real of [
    { NEXT_PUBLIC_APP_ENV: "production" },
    { NEXT_PUBLIC_APP_ENV: " Production " },
    { NEXT_PUBLIC_APP_ENV: "live" },
    // Nobody said which copy of the shop this is
    { NODE_ENV: "production" },
  ]) {
    assert.equal(harnessOn({ ...on, ...real }), false)
    assert.throws(() => assertNoHarnessInProduction({ ...on, ...real }), /DEV_HARNESS=true/)
    assert.doesNotThrow(() => assertNoHarnessInProduction(real))
  }
})

for (const [what, where] of [
  ["production", "production"],
  ["a build that doesn't say where it is for", ""],
]) {
  test(`next build stops with the test page: ${what}`, { timeout: 60_000 }, () => {
    const env = {
      ...process.env,
      DEV_HARNESS: "true",
      NEXT_PUBLIC_APP_ENV: where,
      NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_fake",
      NEXT_TELEMETRY_DISABLED: "1",
    }
    // Next.js decides this itself: a build is NODE_ENV=production
    delete env.NODE_ENV
    delete env.NODE_TEST_CONTEXT
    const next = join(STOREFRONT, "node_modules", "next", "dist", "bin", "next")
    const build = spawnSync(process.execPath, [next, "build"], {
      cwd: STOREFRONT,
      env,
      encoding: "utf8",
    })
    assert.notEqual(build.status, 0)
    assert.match(build.stdout + build.stderr, /DEV_HARNESS=true is not allowed here/)
  })
}
