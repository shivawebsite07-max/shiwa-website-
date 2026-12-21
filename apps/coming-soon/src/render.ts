/**
 * Page layout, home page and the small files Cloudflare Pages needs (Task 2A.2).
 * No JavaScript, no tracking, no outside fonts or images: everything is served from this site.
 */

import { escapeHtml, showField, type Policy } from "./markdown.ts"
import { baseUrl, formatDate, phoneDigits, type Site } from "./site.ts"

/** Footer and sitemap order. Policies first, then grievance and contact (GL-05, CP-04). */
export const PAGE_ORDER = [
  "/policies/shipping",
  "/policies/cod",
  "/policies/returns",
  "/policies/cancellation",
  "/policies/privacy",
  "/policies/terms",
  "/grievance",
  "/contact",
] as const

export const FOOTER_LABELS: Record<(typeof PAGE_ORDER)[number], string> = {
  "/policies/shipping": "Shipping",
  "/policies/cod": "Cash on delivery",
  "/policies/returns": "Returns & exchange",
  "/policies/cancellation": "Cancellation",
  "/policies/privacy": "Privacy",
  "/policies/terms": "Terms",
  "/grievance": "Grievance redressal",
  "/contact": "Contact us",
}

export type Mode = "live" | "preview"

function previewBanner(mode: Mode, hasDummies: boolean): string {
  if (mode === "live" || !hasDummies) return ""
  return `<p class="banner" role="note">Preview: details highlighted like <span class="dummy">this</span> are samples, not real yet.</p>`
}

function footer(site: Site): string {
  const links = PAGE_ORDER.map(
    (path) => `<li><a href="${path}">${escapeHtml(FOOTER_LABELS[path])}</a></li>`,
  ).join("")
  return `<footer class="footer">
  <nav aria-label="Policies and help"><ul class="footer-links"><li><a href="/">Home</a></li>${links}</ul></nav>
  <p class="seller">
    <strong>${showField(site.legalName)}</strong> (trading as ${showField(site.tradingName)})<br>
    ${showField(site.address)}<br>
    GSTIN: ${showField(site.gstin)}
  </p>
</footer>`
}

export function layout(opts: {
  site: Site
  mode: Mode
  hasDummies: boolean
  title: string
  description: string
  path: string
  main: string
}): string {
  const { site, mode, title, description, path, main } = opts
  const canonical = `${baseUrl(site)}${path === "/" ? "/" : path}`
  const robots = mode === "live" ? "" : `\n<meta name="robots" content="noindex">`
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(canonical)}">${robots}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${previewBanner(mode, opts.hasDummies)}
<header class="header"><a class="brand" href="/">${showField(site.tradingName)}</a></header>
<main id="main" class="main">
${main}
</main>
${footer(site)}
</body>
</html>
`
}

export function policyMain(policy: Policy): string {
  return `<article class="policy">
<h1>${escapeHtml(policy.title)}</h1>
<p class="updated">Last updated: <time datetime="${policy.lastUpdated}">${formatDate(policy.lastUpdated)}</time></p>
${policy.html}
</article>`
}

function link(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${label}</a>`
}

export function homeMain(site: Site): string {
  const wa = phoneDigits(site.whatsapp.text)
  const tel = phoneDigits(site.phone.text)
  return `<section class="hero">
<h1>${showField(site.tradingName)}</h1>
<p class="tagline">${showField(site.tagline)}</p>
<p class="soon">Our online store is launching soon. Until then, visit us, call us or message us on WhatsApp.</p>
</section>
<section class="contact" aria-labelledby="contact-heading">
<h2 id="contact-heading">Visit or contact us</h2>
<dl>
<dt>Store address</dt><dd>${showField(site.address)}<br>${link(site.mapLink.text, "Open in Google Maps")}</dd>
<dt>Store hours</dt><dd>${showField(site.storeHours)}</dd>
<dt>Phone</dt><dd><a href="tel:+${tel}">${showField(site.phone)}</a></dd>
<dt>WhatsApp</dt><dd>${link(`https://wa.me/${wa}`, showField(site.whatsapp))}</dd>
<dt>Email</dt><dd><a href="mailto:${escapeHtml(site.emailSupport.text)}">${showField(site.emailSupport)}</a></dd>
<dt>Support hours</dt><dd>${showField(site.hours)}</dd>
<dt>Follow us</dt><dd>${link(site.instagram.text, "Instagram")} · ${link(site.youtube.text, "YouTube")}</dd>
<dt>GSTIN</dt><dd>${showField(site.gstin)}</dd>
</dl>
</section>
<section aria-labelledby="policies-heading">
<h2 id="policies-heading">Our policies</h2>
<ul class="policy-list">${PAGE_ORDER.map((p) => `<li><a href="${p}">${escapeHtml(FOOTER_LABELS[p])}</a></li>`).join("")}</ul>
</section>`
}

export function notFoundMain(): string {
  return `<h1>Page not found</h1>
<p>This page doesn't exist. Go to the <a href="/">home page</a> or see our <a href="/contact">contact details</a>.</p>`
}

/** All pages with their last-changed date, for sitemap.xml. */
export function sitemapXml(site: Site, pages: { path: string; lastUpdated: string }[]): string {
  const urls = pages
    .map(
      (p) =>
        `  <url><loc>${escapeHtml(baseUrl(site) + p.path)}</loc><lastmod>${p.lastUpdated}</lastmod></url>`,
    )
    .join("\n")
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`
}

export function robotsTxt(site: Site, mode: Mode): string {
  if (mode === "preview")
    return "# Preview build: not for search engines\nUser-agent: *\nDisallow: /\n"
  return `User-agent: *\nAllow: /\n\nSitemap: ${baseUrl(site)}/sitemap.xml\n`
}

/**
 * Cloudflare Pages _headers file: security headers on every page (PRD §12 "Browser protection").
 * - HSTS for one year. No "preload" and no "includeSubDomains" yet: both are hard to undo, and the domain is
 *   connected only at launch (Phase 2B/15 adds them when every subdomain is HTTPS).
 * - CSP: this site has no scripts, so none are allowed at all; styles, images and the icon come only from here.
 */
export const CSP = [
  "default-src 'none'",
  "style-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ")

export function headersFile(mode: Mode): string {
  const lines = [
    "/*",
    "  Strict-Transport-Security: max-age=31536000",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  X-Frame-Options: DENY",
    `  Content-Security-Policy: ${CSP}`,
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()",
    "  Cross-Origin-Opener-Policy: same-origin",
  ]
  if (mode === "preview") lines.push("  X-Robots-Tag: noindex")
  return lines.join("\n") + "\n"
}
