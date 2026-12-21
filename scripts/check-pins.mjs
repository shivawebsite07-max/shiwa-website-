// Version pin check (Phase 1 fix after Dependabot PRs #2-#4; ADR 0002, CLAUDE.md "Stack (pinned)").
// Fails when:
//   - an image in the CI workflow differs from the same image in docker-compose.dev.yml (CI must test what we run),
//   - the Node version in the dev Dockerfile differs from .nvmrc (which CI uses),
//   - Postgres, Redis or Node moves to another major version than the one ADR 0002 pins.
// A major upgrade is a planned task: change PINNED_MAJORS here, ADR 0002 and every file together.
// Run: `pnpm pins:check`. Logic is in `evaluatePins` so it can be tested (scripts/check-pins.test.mjs).
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

/** Major versions agreed in ADR 0002. */
export const PINNED_MAJORS = { postgres: 17, redis: 7, node: 22 }

/** Map image name (e.g. "postgres") to the full reference ("postgres:17.12-alpine@sha256:..."). */
export function findImages(text) {
  const images = {}
  for (const match of text.matchAll(/^\s*image:\s*["']?([^\s"'#]+)/gm)) {
    const ref = match[1]
    const name = ref.split("@")[0].split(":")[0]
    images[name] = ref
  }
  return images
}

/** "postgres:17.12-alpine@sha256:..." -> 17; null when there is no numeric tag. */
export function majorOf(ref) {
  const tag = ref.split("@")[0].split(":")[1] ?? ""
  const m = /^v?(\d+)/.exec(tag)
  return m ? Number(m[1]) : null
}

/** "FROM node:22.23.5-alpine@sha256:..." -> "22.23.5"; null when not found. */
export function dockerfileNodeVersion(text) {
  const m = /^FROM\s+node:(\d+(?:\.\d+){0,2})/m.exec(text)
  return m ? m[1] : null
}

/**
 * @param {{ compose: string, ci: string, dockerfile: string, nvmrc: string }} files file contents
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function evaluatePins({ compose, ci, dockerfile, nvmrc }) {
  const problems = []
  const composeImages = findImages(compose)
  const ciImages = findImages(ci)

  for (const [name, ref] of Object.entries(ciImages)) {
    if (!composeImages[name]) problems.push(`CI uses image "${name}" that docker-compose.dev.yml does not have`)
    else if (composeImages[name] !== ref)
      problems.push(`${name}: CI uses ${ref} but docker-compose.dev.yml uses ${composeImages[name]}`)
  }

  for (const name of ["postgres", "redis"]) {
    const ref = composeImages[name]
    if (!ref) {
      problems.push(`docker-compose.dev.yml has no ${name} image`)
      continue
    }
    if (!ref.includes("@sha256:")) problems.push(`${name}: image is not pinned by digest (${ref})`)
    const major = majorOf(ref)
    if (major !== PINNED_MAJORS[name])
      problems.push(`${name}: major version ${major} differs from the pinned ${PINNED_MAJORS[name]} (ADR 0002)`)
  }

  const nodeVersion = dockerfileNodeVersion(dockerfile)
  const wanted = nvmrc.trim()
  if (!nodeVersion) problems.push("docker/dev/node.Dockerfile has no FROM node:<version> line")
  else {
    if (nodeVersion !== wanted) problems.push(`node: Dockerfile uses ${nodeVersion} but .nvmrc says ${wanted}`)
    if (Number(nodeVersion.split(".")[0]) !== PINNED_MAJORS.node)
      problems.push(`node: major version ${nodeVersion.split(".")[0]} differs from the pinned ${PINNED_MAJORS.node} (ADR 0002)`)
  }

  return { ok: problems.length === 0, problems }
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..")
  const read = (path) => readFileSync(join(root, path), "utf8")
  const result = evaluatePins({
    compose: read("docker-compose.dev.yml"),
    ci: read(".github/workflows/ci.yml"),
    dockerfile: read("docker/dev/node.Dockerfile"),
    nvmrc: read(".nvmrc"),
  })
  for (const p of result.problems) console.error(`pins: ${p}`)
  console.log(result.ok ? "pins: OK (CI, Docker and .nvmrc agree; majors as in ADR 0002)" : "pins: FAILED")
  process.exit(result.ok ? 0 : 1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
