import { describe, expect, it } from "vitest"
import {
  PolicyError,
  cleanMarkdown,
  escapeHtml,
  fillPlaceholders,
  markdownToHtml,
  renderPolicy,
  splitFrontMatter,
} from "../markdown.ts"
import { parseSite } from "../site.ts"
import { realSiteJson } from "./fixtures.ts"

const known = new Set(["/", "/contact", "/grievance"])

describe("splitFrontMatter", () => {
  it("reads title, slug and a real date; a placeholder date counts as none", () => {
    const src =
      '---\ntitle: Contact us\nslug: /contact\nlast_updated: "{LAST_UPDATED}"\n---\n# Hi\n'
    expect(splitFrontMatter(src, "c.md")).toEqual({
      meta: { title: "Contact us", slug: "/contact", lastUpdated: null },
      body: "# Hi\n",
    })
    const dated = src.replace('"{LAST_UPDATED}"', "2027-01-02")
    expect(splitFrontMatter(dated, "c.md").meta.lastUpdated).toBe("2027-01-02")
  })
  it.each([
    ["no front matter", "# Hi"],
    ["no title", "---\nslug: /a\n---\n"],
    ["bad slug", "---\ntitle: A\nslug: contact\n---\n"],
  ])("refuses %s", (_, src) => {
    expect(() => splitFrontMatter(src, "x.md")).toThrow(PolicyError)
  })
})

describe("cleanMarkdown", () => {
  it("removes lawyer and owner notes, inline and in brackets", () => {
    const body = [
      "Keep this. **LAWYER:** remove this part.",
      "Rows kept (**LAWYER/CA:** confirm the period) here.",
      "Reply soon. **Owner:** confirm this.",
      "**LAWYER:** a whole line note.",
    ].join("\n")
    const { markdown } = cleanMarkdown(body)
    expect(markdown).toBe("Keep this.\nRows kept here.\nReply soon.\n")
    expect(markdown).not.toMatch(/LAWYER|Owner/)
  })

  it("removes brackets around setting values but keeps links", () => {
    const { markdown } = cleanMarkdown("Free above **[₹999]**, see [Returns](/policies/returns).")
    expect(markdown).toBe("Free above **₹999**, see [Returns](/policies/returns).\n")
  })

  it("drops headings left empty and reports them", () => {
    const body =
      "## 1. A\n\nText\n\n## 2. B\n\n**LAWYER:** draft this.\n\n## 3. C\n\nMore\n\n## 4. D\n"
    const { markdown, droppedHeadings } = cleanMarkdown(body)
    expect(droppedHeadings).toEqual(["2. B", "4. D"])
    expect(markdown).toBe("## 1. A\n\nText\n\n## 3. C\n\nMore\n")
  })

  it("keeps a heading followed by a deeper subheading", () => {
    expect(cleanMarkdown("## A\n### A.1\ntext\n").droppedHeadings).toEqual([])
  })
})

describe("markdownToHtml", () => {
  it("shows raw HTML as text, never as markup", () => {
    const html = markdownToHtml('Hi <script>alert("x")</script>\n\n<div>block</div>\n', known)
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<div>")
    expect(html).toContain("&lt;script&gt;")
  })

  it("keeps links to our pages and turns links to missing pages into text", () => {
    const html = markdownToHtml("[Contact](/contact) and [Track order](/track)\n", known)
    expect(html).toContain('<a href="/contact">Contact</a>')
    expect(html).toContain("and Track order")
    expect(html).not.toContain("/track")
  })

  it("marks outside links noopener", () => {
    expect(markdownToHtml("[Site](https://example.com)\n", known)).toContain(
      'rel="noopener noreferrer"',
    )
  })
})

describe("fillPlaceholders", () => {
  const values = {
    NAME: { text: "A & B", dummy: false },
    PHONE: { text: "+91 0", dummy: true },
    LINK: { text: "https://x.example/?a=1&b=2", dummy: false },
  }
  it("escapes values and marks dummies", () => {
    const out = fillPlaceholders(
      '<p>{NAME} {PHONE}</p><a href="%7BLINK%7D">map</a><a href="{LINK}">m</a>',
      values,
      "f.md",
    )
    expect(out).toBe(
      '<p>A &amp; B <span class="dummy" title="Sample value, not real yet">+91 0</span></p>' +
        '<a href="https://x.example/?a=1&amp;b=2">map</a><a href="https://x.example/?a=1&amp;b=2">m</a>',
    )
  })
  it("stops on an unknown placeholder", () => {
    expect(() => fillPlaceholders("{NOPE}", values, "f.md")).toThrow(
      "f.md: unknown placeholder {NOPE}.",
    )
  })
})

describe("renderPolicy", () => {
  it("renders a full policy with the site's date and details", () => {
    const site = parseSite(realSiteJson())
    const src = [
      "---",
      "title: Grievance redressal",
      "slug: /grievance",
      'last_updated: "{LAST_UPDATED}"',
      "---",
      "",
      "# Grievance redressal",
      "",
      "Officer: **{GRIEVANCE_OFFICER_NAME}**, {LEGAL_NAME}. Updated {LAST_UPDATED}. Site: {DOMAIN}.",
    ].join("\n")
    const policy = renderPolicy(src, "grievance.md", site, known)
    expect(policy.title).toBe("Grievance redressal")
    expect(policy.lastUpdated).toBe("2026-12-21")
    expect(policy.html).not.toContain("<h1>")
    expect(policy.html).toContain(
      "Officer: <strong>A. Officer</strong>, Example Traders. Updated 21 Dec 2026. Site: shop.example.com.",
    )
  })
})

describe("escapeHtml", () => {
  it("escapes the five special characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    )
  })
})
