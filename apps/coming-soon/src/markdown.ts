/**
 * Turns the policy drafts in content/policies/*.md into safe HTML for the coming-soon site (Task 2A.2, CP-04).
 * Phase 13 can reuse these functions for the real storefront.
 *
 * Steps, in order:
 *  1. Front matter (title, slug, last_updated) is read and removed.
 *  2. Internal notes are removed: "**LAWYER:** …" and "**Owner:** …" to the end of the line, and
 *     "(**LAWYER/CA:** …)" in brackets. A heading left with no text under it is dropped (and reported).
 *  3. Setting values in square brackets, such as [₹999] or [7 days], lose their brackets. The admin
 *     settings fill them in from Phase 5; until then the defaults agreed in docs/decisions.md are shown.
 *  4. Markdown becomes HTML. Raw HTML in the source is shown as text, never run. Links to pages this site
 *     doesn't have (such as /track) become plain text.
 *  5. {PLACEHOLDERS} are replaced with the shop details from content/site.json, HTML-escaped. Dummy values
 *     are wrapped in a "sample" marker.
 */

import { Marked, type Tokens } from "marked"
import { formatDate, type Field, type Site } from "./site.ts"

export class PolicyError extends Error {
  override name = "PolicyError"
}

export type FrontMatter = { title: string; slug: string; lastUpdated: string | null }

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Reads the simple "key: value" front matter our drafts use. */
export function splitFrontMatter(
  source: string,
  file: string,
): { meta: FrontMatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source)
  if (!match) throw new PolicyError(`${file}: missing front matter (--- … ---).`)
  const values: Record<string, string> = {}
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const pair = /^([a-z_]+):\s*(.*)$/.exec(line.trim())
    if (pair?.[1]) values[pair[1]] = (pair[2] ?? "").replace(/^"(.*)"$/, "$1").trim()
  }
  const title = values.title
  const slug = values.slug
  if (!title) throw new PolicyError(`${file}: front matter needs a title.`)
  if (!slug || !/^\/[a-z0-9/-]+$/.test(slug)) {
    throw new PolicyError(`${file}: front matter needs a slug like /policies/shipping.`)
  }
  const date = values.last_updated
  const lastUpdated = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
  return { meta: { title, slug, lastUpdated }, body: match[2] ?? "" }
}

const NOTE_IN_BRACKETS = /\s*\(\*\*(?:LAWYER(?:\/CA)?|Owner):\*\*[^)]*\)/g
const NOTE_TO_LINE_END = /[ \t]*\*\*(?:LAWYER(?:\/CA)?|Owner):\*\*.*$/gm
const SETTING_IN_BRACKETS = /\[([^\]\n]+)\](?![(:])/g

/** Steps 2 and 3. Returns the cleaned markdown and the headings that were dropped because they became empty. */
export function cleanMarkdown(body: string): { markdown: string; droppedHeadings: string[] } {
  const withoutNotes = body.replace(NOTE_IN_BRACKETS, "").replace(NOTE_TO_LINE_END, "")
  const lines = withoutNotes.replace(SETTING_IN_BRACKETS, "$1").split(/\r?\n/)

  // Drop a heading when the next non-blank line is a heading of the same or a higher level, or the end.
  const droppedHeadings: string[] = []
  const kept: string[] = []
  const level = (line: string) => /^(#{1,6})\s/.exec(line)?.[1]?.length ?? 0
  lines.forEach((line, index) => {
    const own = level(line)
    if (own > 0) {
      const next = lines.slice(index + 1).find((l) => l.trim() !== "")
      const nextLevel = next === undefined ? 1 : level(next)
      if (nextLevel > 0 && nextLevel <= own) {
        droppedHeadings.push(line.replace(/^#+\s*/, ""))
        return
      }
    }
    kept.push(line)
  })
  const markdown =
    kept
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  return { markdown, droppedHeadings }
}

/** Step 4. knownPaths are the pages this site has; other internal links become text. */
export function markdownToHtml(markdown: string, knownPaths: ReadonlySet<string>): string {
  const marked = new Marked({
    gfm: true,
    // The drafts write address blocks on separate lines, so a single line break is kept
    breaks: true,
    async: false,
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag): string {
        return escapeHtml(text)
      },
      link({ href, title, tokens }: Tokens.Link): string {
        const text = this.parser.parseInline(tokens)
        const isPlaceholder = /^(\{|%7B)[A-Z_]+(\}|%7D)$/.test(href)
        if (href.startsWith("/") && !knownPaths.has(href)) return text
        const external = /^https?:/.test(href) || isPlaceholder
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : ""
        const rel = external ? ' rel="noopener noreferrer"' : ""
        return `<a href="${escapeHtml(href)}"${titleAttr}${rel}>${text}</a>`
      },
    },
  })
  return marked.parse(markdown) as string
}

/** The {PLACEHOLDER} names the drafts use, mapped to shop details. */
export function placeholderValues(site: Site, lastUpdated: string): Record<string, Field> {
  const host = new URL(site.siteUrl.text).host
  return {
    LEGAL_NAME: site.legalName,
    ENTITY_TYPE: site.entityType,
    GSTIN: site.gstin,
    ADDRESS: site.address,
    PHONE: site.phone,
    WHATSAPP: site.whatsapp,
    EMAIL_SUPPORT: site.emailSupport,
    DOMAIN: { text: host, dummy: site.siteUrl.dummy },
    HOURS: site.hours,
    STORE_HOURS: site.storeHours,
    MAP_LINK: site.mapLink,
    CONSUMER_CARE_NAME: site.consumerCareName,
    GRIEVANCE_OFFICER_NAME: site.grievanceName,
    GRIEVANCE_OFFICER_DESIGNATION: site.grievanceDesignation,
    GRIEVANCE_EMAIL: site.grievanceEmail,
    GRIEVANCE_PHONE: site.grievancePhone,
    LAST_UPDATED: { text: formatDate(lastUpdated), dummy: false },
  }
}

/** Wraps a dummy value so preview pages show it as a sample. */
export function showField(field: Field): string {
  const text = escapeHtml(field.text)
  return field.dummy
    ? `<span class="dummy" title="Sample value, not real yet">${text}</span>`
    : text
}

/** Step 5. Every placeholder must be known: an unknown one stops the build. */
export function fillPlaceholders(
  html: string,
  values: Record<string, Field>,
  file: string,
): string {
  const lookup = (name: string): Field => {
    const value = values[name]
    if (!value) throw new PolicyError(`${file}: unknown placeholder {${name}}.`)
    return value
  }
  return html
    .replace(/href="(?:\{|%7B)([A-Z_]+)(?:\}|%7D)"/g, (_, name: string) => {
      return `href="${escapeHtml(lookup(name).text)}"`
    })
    .replace(/\{([A-Z_]+)\}/g, (_, name: string) => showField(lookup(name)))
}

export type Policy = {
  title: string
  slug: string
  lastUpdated: string
  /** Body HTML without the first-level heading (the page layout prints the title) */
  html: string
  droppedHeadings: string[]
}

/** All five steps for one policy file. */
export function renderPolicy(
  source: string,
  file: string,
  site: Site,
  knownPaths: ReadonlySet<string>,
): Policy {
  const { meta, body } = splitFrontMatter(source, file)
  const lastUpdated = meta.lastUpdated ?? site.policiesLastUpdated
  const { markdown, droppedHeadings } = cleanMarkdown(body.replace(/^#\s+.*\n/m, ""))
  const html = fillPlaceholders(
    markdownToHtml(markdown, knownPaths),
    placeholderValues(site, lastUpdated),
    file,
  )
  return { title: meta.title, slug: meta.slug, lastUpdated, html, droppedHeadings }
}
