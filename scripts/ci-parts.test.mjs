// The big tests on GitHub are split over several machines (.github/workflows/ci.yml). A part that is missing there would leave out
// tests without anybody noticing, so this compares the list of parts with the number that Jest divides by.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")

test("every part of the big tests has a machine", () => {
  const parts = /part: \[(.+)\]/
    .exec(ci)[1]
    .split(",")
    .map((part) => part.trim().replaceAll('"', ""))
  const [, of] = /--shard=\$\{\{ matrix\.part \}\}\/(\d+)/.exec(ci)
  const numbers = Array.from({ length: Number(of) }, (_, i) => String(i + 1))
  assert.deepEqual(parts, [...numbers, "builds"])
})

test("the job that main requires waits for all parts, and a part that didn't run isn't green", () => {
  const result = ci.slice(ci.indexOf("\n  integration:\n"))
  assert.match(result, /name: Integration tests, builds, E2E\n/)
  assert.match(result, /needs: parts\n/)
  assert.match(result, /if: always\(\)\n/)
  assert.match(result, /RESULT: \$\{\{ needs\.parts\.result \}\}\n/)
  assert.match(result, /\[ "\$RESULT" = "success" \]/)
  assert.doesNotMatch(ci, /continue-on-error/)
})
