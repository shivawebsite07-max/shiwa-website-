/**
 * Builds the coming-soon site into apps/coming-soon/dist (Task 2A.2).
 *
 *   pnpm --filter @shiva/coming-soon build        preview build (dummy values allowed, marked as samples)
 *   pnpm --filter @shiva/coming-soon build:live   live build (stops if any [DUMMY] value is left)
 *
 * On Cloudflare Pages the mode is chosen by itself: a build of the production branch (main) is "live",
 * every other branch is a "preview". SITE_MODE=live|preview overrides that.
 */

import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { renderPolicy, type Policy } from "./markdown.ts"
import {
  PAGE_ORDER,
  headersFile,
  homeMain,
  layout,
  notFoundMain,
  policyMain,
  robotsTxt,
  sitemapXml,
  type Mode,
} from "./render.ts"
import { dummyFields, parseSite, type Site } from "./site.ts"

export class BuildError extends Error {
  override name = "BuildError"
}

export type Env = Record<string, string | undefined>

/** live on Cloudflare Pages' production branch, preview everywhere else, unless SITE_MODE says otherwise. */
export function chooseMode(env: Env): Mode {
  const forced = env.SITE_MODE?.trim().toLowerCase()
  if (forced === "live" || forced === "preview") return forced
  if (forced) throw new BuildError(`SITE_MODE must be "live" or "preview" (got "${forced}").`)
  const productionBranch = env.PRODUCTION_BRANCH?.trim() || "main"
  return env.CF_PAGES === "1" && env.CF_PAGES_BRANCH === productionBranch ? "live" : "preview"
}

export type BuildResult = {
  mode: Mode
  files: string[]
  dummies: string[]
  warnings: string[]
}

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..")

export function buildSite(opts: { contentDir: string; outDir: string; mode: Mode }): BuildResult {
  const { contentDir, outDir, mode } = opts
  const site: Site = parseSite(JSON.parse(readFileSync(join(contentDir, "site.json"), "utf8")))
  const dummies = dummyFields(site)
  if (mode === "live" && dummies.length > 0) {
    throw new BuildError(
      `Live build stopped: content/site.json still has [DUMMY] values in: ${dummies.join(", ")}. ` +
        `Replace them with the real details first (a fake GSTIN must never reach a KYC reviewer).`,
    )
  }

  const knownPaths = new Set<string>(["/", ...PAGE_ORDER])
  const policyDir = join(contentDir, "policies")
  const policies = new Map<string, Policy>()
  for (const file of readdirSync(policyDir).filter((f) => f.endsWith(".md") && f !== "README.md")) {
    const policy = renderPolicy(readFileSync(join(policyDir, file), "utf8"), file, site, knownPaths)
    if (!knownPaths.has(policy.slug)) {
      throw new BuildError(`${file}: slug ${policy.slug} is not one of this site's pages.`)
    }
    policies.set(policy.slug, policy)
  }
  const missing = PAGE_ORDER.filter((path) => !policies.has(path))
  if (missing.length > 0) throw new BuildError(`Missing policy files for: ${missing.join(", ")}`)

  const warnings = [...policies.values()].flatMap((p) =>
    p.droppedHeadings.map((h) => `${p.slug}: section "${h}" has no text yet (left out).`),
  )

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(join(outDir, "policies"), { recursive: true })
  const files: string[] = []
  const write = (name: string, content: string) => {
    writeFileSync(join(outDir, name), content)
    files.push(name)
  }
  const page = (title: string, description: string, path: string, main: string) =>
    layout({ site, mode, hasDummies: dummies.length > 0, title, description, path, main })

  write(
    "index.html",
    page(`${site.tradingName.text} · Launching soon`, site.tagline.text, "/", homeMain(site)),
  )
  for (const path of PAGE_ORDER) {
    const policy = policies.get(path) as Policy
    // Pages serves /policies/shipping from policies/shipping.html
    write(
      `${path.slice(1)}.html`,
      page(
        `${policy.title} · ${site.tradingName.text}`,
        `${policy.title} for ${site.tradingName.text}.`,
        path,
        policyMain(policy),
      ),
    )
  }
  write(
    "404.html",
    page(`Page not found · ${site.tradingName.text}`, site.tagline.text, "/404", notFoundMain()),
  )
  write(
    "sitemap.xml",
    sitemapXml(site, [
      { path: "/", lastUpdated: site.policiesLastUpdated },
      ...PAGE_ORDER.map((path) => ({
        path,
        lastUpdated: (policies.get(path) as Policy).lastUpdated,
      })),
    ]),
  )
  write("robots.txt", robotsTxt(site, mode))
  write("_headers", headersFile(mode))
  for (const asset of ["styles.css", "favicon.svg"]) {
    copyFileSync(join(APP_DIR, "public", asset), join(outDir, asset))
    files.push(asset)
  }
  return { mode, files, dummies, warnings }
}

function main(): void {
  const mode = chooseMode(process.env)
  const result = buildSite({
    contentDir: resolve(APP_DIR, "..", "..", "content"),
    outDir: join(APP_DIR, "dist"),
    mode,
  })
  for (const warning of result.warnings) console.warn(`! ${warning}`)
  if (result.dummies.length > 0) {
    console.warn(`! Preview build: ${result.dummies.length} details are still [DUMMY] samples.`)
  }
  console.log(
    `✓ Built ${result.files.length} files in apps/coming-soon/dist (${result.mode} mode).`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`✖ ${(error as Error).message}`)
    process.exit(1)
  }
}
