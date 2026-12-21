import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { dockerfileNodeVersion, evaluatePins, findImages, majorOf } from "./check-pins.mjs"

const PG17 = "postgres:17.12-alpine@sha256:aaa"
const RD7 = "redis:7.4.12-alpine@sha256:bbb"
const compose = (pg = PG17, rd = RD7) =>
  `services:\n  postgres:\n    image: ${pg}\n  redis:\n    image: ${rd}\n  mailpit:\n    image: axllent/mailpit:v1.35.1@sha256:ccc\n`
const ci = (pg = PG17, rd = RD7) => `    services:\n      postgres:\n        image: ${pg}\n      redis:\n        image: ${rd}\n`
const dockerfile = (v = "22.23.5") => `# comment\nFROM node:${v}-alpine@sha256:ddd\n`
const good = { compose: compose(), ci: ci(), dockerfile: dockerfile(), nvmrc: "22.23.5\n" }

test("passes when CI, compose, Dockerfile and .nvmrc agree on the pinned majors", () => {
  assert.deepEqual(evaluatePins(good), { ok: true, problems: [] })
})

test("fails on a Postgres major upgrade in compose only (Dependabot PR #3), naming both problems", () => {
  const r = evaluatePins({ ...good, compose: compose("postgres:19.0-alpine@sha256:eee") })
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => p.includes("CI uses postgres:17.12")))
  assert.ok(r.problems.some((p) => p.includes("major version 19 differs from the pinned 17")))
})

test("fails on a Redis major upgrade even when CI is changed to match (PR #2)", () => {
  const rd8 = "redis:8.12.2-alpine@sha256:fff"
  const r = evaluatePins({ ...good, compose: compose(PG17, rd8), ci: ci(PG17, rd8) })
  assert.deepEqual(r.problems, ["redis: major version 8 differs from the pinned 7 (ADR 0002)"])
})

test("fails on a Node major upgrade in the Dockerfile (PR #4)", () => {
  const r = evaluatePins({ ...good, dockerfile: dockerfile("26.15.1") })
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => p.includes("Dockerfile uses 26.15.1 but .nvmrc says 22.23.5")))
  assert.ok(r.problems.some((p) => p.includes("major version 26 differs from the pinned 22")))
})

test("fails when a patch update reaches compose but not CI, so CI never tests something we do not run", () => {
  const r = evaluatePins({ ...good, compose: compose("postgres:17.13-alpine@sha256:ggg") })
  assert.deepEqual(r.problems, [
    "postgres: CI uses postgres:17.12-alpine@sha256:aaa but docker-compose.dev.yml uses postgres:17.13-alpine@sha256:ggg",
  ])
})

test("fails on a missing digest, a missing image and a CI-only image", () => {
  const r = evaluatePins({
    compose: "  redis:\n    image: redis:7.4.12-alpine\n",
    ci: "        image: redis:7.4.12-alpine\n        image: elasticsearch:9\n",
    dockerfile: dockerfile(),
    nvmrc: "22.23.5",
  })
  assert.deepEqual(r.problems, [
    'CI uses image "elasticsearch" that docker-compose.dev.yml does not have',
    "docker-compose.dev.yml has no postgres image",
    "redis: image is not pinned by digest (redis:7.4.12-alpine)",
  ])
})

test("fails when the Dockerfile has no node base image", () => {
  const r = evaluatePins({ ...good, dockerfile: "FROM alpine:3\n" })
  assert.deepEqual(r.problems, ["docker/dev/node.Dockerfile has no FROM node:<version> line"])
})

test("helpers read names, majors and versions", () => {
  assert.deepEqual(Object.keys(findImages(compose())), ["postgres", "redis", "axllent/mailpit"])
  assert.equal(majorOf("axllent/mailpit:v1.35.1@sha256:x"), 1)
  assert.equal(majorOf("shiva-jewel-dev-node:local"), null)
  assert.equal(majorOf("postgres"), null)
  assert.equal(dockerfileNodeVersion("FROM node:22-alpine"), "22")
})

test("the real repository files pass", () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")
  const r = evaluatePins({
    compose: read("docker-compose.dev.yml"),
    ci: read(".github/workflows/ci.yml"),
    dockerfile: read("docker/dev/node.Dockerfile"),
    nvmrc: read(".nvmrc"),
  })
  assert.deepEqual(r.problems, [])
})
