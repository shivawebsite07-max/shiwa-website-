import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { BuildError, buildSite, chooseMode } from "../build.ts"
import { CSP, PAGE_ORDER } from "../render.ts"
import { realSiteJson } from "./fixtures.ts"

const REPO_CONTENT = join(import.meta.dirname, "..", "..", "..", "..", "content")
const PAGES = ["index.html", ...PAGE_ORDER.map((p) => `${p.slice(1)}.html`), "404.html"]

let work: string
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "coming-soon-"))
})
afterAll(() => rmSync(work, { recursive: true, force: true }))

/** A copy of the repository's content folder, with site.json replaced when given. */
function contentCopy(name: string, siteJson?: unknown): string {
  const dir = join(work, name)
  cpSync(REPO_CONTENT, dir, { recursive: true })
  if (siteJson) writeFileSync(join(dir, "site.json"), JSON.stringify(siteJson))
  return dir
}

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")

describe("chooseMode", () => {
  it("is live only on Cloudflare Pages' production branch", () => {
    expect(chooseMode({})).toBe("preview")
    expect(chooseMode({ CF_PAGES: "1", CF_PAGES_BRANCH: "main" })).toBe("live")
    expect(chooseMode({ CF_PAGES: "1", CF_PAGES_BRANCH: "claude/x" })).toBe("preview")
    expect(chooseMode({ CF_PAGES: "1", CF_PAGES_BRANCH: "prod", PRODUCTION_BRANCH: "prod" })).toBe(
      "live",
    )
  })
  it("can be forced, and refuses unknown modes", () => {
    expect(chooseMode({ SITE_MODE: "LIVE" })).toBe("live")
    expect(chooseMode({ SITE_MODE: "preview", CF_PAGES: "1", CF_PAGES_BRANCH: "main" })).toBe(
      "preview",
    )
    expect(() => chooseMode({ SITE_MODE: "prod" })).toThrow(BuildError)
  })
})

describe("preview build of the repository's real content (some details still dummy)", () => {
  let out: string
  let result: ReturnType<typeof buildSite>
  beforeAll(() => {
    out = join(work, "preview-out")
    result = buildSite({ contentDir: REPO_CONTENT, outDir: out, mode: "preview" })
  })

  it("writes every page and file", () => {
    for (const file of [
      ...PAGES,
      "sitemap.xml",
      "robots.txt",
      "_headers",
      "styles.css",
      "favicon.svg",
    ]) {
      expect(existsSync(join(out, file)), file).toBe(true)
    }
    expect(result.dummies.length).toBeGreaterThan(0)
  })

  it.each(PAGES)(
    "%s has the footer with every link and the seller's name, address and GSTIN",
    (page) => {
      const html = read(out, page)
      for (const path of ["/", ...PAGE_ORDER]) expect(html).toContain(`href="${path}"`)
      expect(html).toMatch(
        /<footer[\s\S]*Shiva Jewel&#39;s<\/strong> \(trading as Shiva Jewel\)[\s\S]*324, Ground Floor, Nawada Bazar, Najafgarh, New Delhi 110043[\s\S]*GSTIN: 07AHFPM2872A1ZM/,
      )
      expect(html).toContain('<meta name="robots" content="noindex">')
      expect(html).toContain("Preview: details highlighted")
    },
  )

  it.each(PAGE_ORDER.map((p) => `${p.slice(1)}.html`))("%s shows its last-updated date", (page) => {
    expect(read(out, page)).toContain(
      'Last updated: <time datetime="2026-12-21">21 Dec 2026</time>',
    )
  })

  it.each(PAGES)("%s has no internal notes, placeholders or scripts left", (page) => {
    const html = read(out, page)
    expect(html).not.toMatch(/LAWYER|\bOwner:|DRAFT|\[DUMMY\]|\{[A-Z_]+\}|%7B[A-Z_]+%7D|<script/i)
    // No outside resources (the canonical link is an address, not a download): the CSP allows only this site
    expect(html).not.toMatch(
      /<link(?![^>]*rel="canonical")[^>]+href="https?:|<img[^>]+src="https?:/,
    )
  })

  it("never calls the jewellery gold or silver (CLAUDE.md rule 19) on the home page", () => {
    expect(read(out, "index.html")).not.toMatch(/\b(gold|silver)\b/i)
  })

  it("every internal link points at a page that exists", () => {
    const missing: string[] = []
    for (const page of PAGES) {
      for (const [, href] of read(out, page).matchAll(/href="(\/[^"#]*)"/g)) {
        const path = href as string
        const file =
          path === "/"
            ? "index.html"
            : existsSync(join(out, path.slice(1)))
              ? path.slice(1)
              : `${path.slice(1)}.html`
        if (!existsSync(join(out, file))) missing.push(`${page} → ${path}`)
      }
    }
    expect(missing).toEqual([])
  })

  it("keeps search engines away from previews", () => {
    expect(read(out, "robots.txt")).toContain("Disallow: /")
    expect(read(out, "_headers")).toContain("X-Robots-Tag: noindex")
  })

  it("has no empty sections, and the terms show section 10 (limitation of liability)", () => {
    expect(result.warnings).toEqual([])
    const terms = read(out, "policies/terms.html")
    expect(terms).toMatch(
      /10\. Limitation of liability<\/h2>[\s\S]*10\.1<\/strong> Nothing in these terms/,
    )
    expect(terms).toContain("courts at New Delhi")
  })
})

describe("live build", () => {
  it("stops while any [DUMMY] value is left, and names the fields", () => {
    expect(() =>
      buildSite({ contentDir: REPO_CONTENT, outDir: join(work, "live-fail"), mode: "live" }),
    ).toThrow(/Live build stopped: content\/site.json still has \[DUMMY\] values in: siteUrl\./)
    expect(existsSync(join(work, "live-fail"))).toBe(false)
  })

  describe("with real details", () => {
    let out: string
    beforeAll(() => {
      out = join(work, "live-out")
      buildSite({
        contentDir: contentCopy("live-content", realSiteJson()),
        outDir: out,
        mode: "live",
      })
    })

    it("has no sample markers and lets search engines in", () => {
      for (const page of PAGES) {
        const html = read(out, page)
        expect(html).not.toContain('class="dummy"')
        expect(html).not.toContain("noindex")
      }
      expect(read(out, "robots.txt")).toBe(
        "User-agent: *\nAllow: /\n\nSitemap: https://shop.example.com/sitemap.xml\n",
      )
      expect(read(out, "_headers")).not.toContain("X-Robots-Tag")
    })

    it("lists every page in the sitemap with its date", () => {
      const xml = read(out, "sitemap.xml")
      for (const path of ["/", ...PAGE_ORDER]) {
        expect(xml).toContain(
          `<loc>https://shop.example.com${path}</loc><lastmod>2026-12-21</lastmod>`,
        )
      }
    })

    it("fills in the real seller details on the contact page", () => {
      const html = read(out, "contact.html")
      expect(html).toContain("Example Traders (Proprietorship)")
      expect(html).toContain("07ABCDE1234F1Z5")
      expect(html).toContain('href="https://maps.example.com/?q=store"')
    })
  })
})

describe("_headers", () => {
  it("sends the security headers on every path", () => {
    const out = join(work, "headers-out")
    buildSite({ contentDir: REPO_CONTENT, outDir: out, mode: "preview" })
    const headers = read(out, "_headers")
    expect(headers.startsWith("/*\n")).toBe(true)
    for (const line of [
      "Strict-Transport-Security: max-age=31536000",
      "X-Content-Type-Options: nosniff",
      "Referrer-Policy: strict-origin-when-cross-origin",
      `Content-Security-Policy: ${CSP}`,
    ]) {
      expect(headers).toContain(line)
    }
    expect(CSP).toContain("frame-ancestors 'none'")
    expect(CSP).toContain("default-src 'none'")
  })
})

describe("broken content", () => {
  it("stops when a policy file is missing", () => {
    const dir = contentCopy("missing-policy")
    rmSync(join(dir, "policies", "cod.md"))
    expect(() => buildSite({ contentDir: dir, outDir: join(work, "o1"), mode: "preview" })).toThrow(
      "Missing policy files for: /policies/cod",
    )
  })
  it("stops on a policy whose slug is not one of the pages", () => {
    const dir = contentCopy("bad-slug")
    writeFileSync(join(dir, "policies", "extra.md"), "---\ntitle: X\nslug: /extra\n---\nText\n")
    expect(() => buildSite({ contentDir: dir, outDir: join(work, "o2"), mode: "preview" })).toThrow(
      "extra.md: slug /extra is not one of this site's pages.",
    )
  })
})
