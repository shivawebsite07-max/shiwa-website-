# Coming-soon site (Task 2A.2)

A small static site with the shop's contact details and all policy pages, so Razorpay, Cashfree and Meta can
check us before the real store exists (PRD §20 "Payment gateway KYC", §23; GL-05 footer, CP-04 policies).
It is hosted for free on Cloudflare Pages. Setting it up, click by click: `infra/cloudflare/README-2A.md`, part 4.

## Where the text comes from

| What | File | Notes |
|---|---|---|
| Shop details (name, GSTIN, phone, hours, links, grievance officer) | `content/site.json` | Values starting with `[DUMMY]` are placeholders |
| Policy pages | `content/policies/*.md` | The real storefront reuses the same files in Phase 13 |

The build removes the lawyer and owner notes, fills in `{PLACEHOLDERS}` from `content/site.json`, and shows
setting values such as `[₹999]` without brackets (the defaults agreed in `docs/decisions.md`).

## The dummy-value rule

- A **preview** build (any branch except `main`, or on your computer) shows dummy values highlighted in yellow,
  with a banner, and tells search engines to stay away.
- A **live** build (Cloudflare Pages, branch `main`) **stops** while any `[DUMMY]` value is left, so a fake
  GSTIN can never reach a KYC reviewer. Replace every `[DUMMY] …` value in `content/site.json` (remove the
  word `[DUMMY]` too) before the site goes live.

## Commands

```bash
pnpm --filter @shiva/coming-soon build
```
Preview build into `apps/coming-soon/dist`.

```bash
pnpm --filter @shiva/coming-soon preview
```
Builds, then shows the site at http://localhost:8788 with the same headers Cloudflare will send.

```bash
pnpm --filter @shiva/coming-soon build:live
```
Live build: fails while dummy values are left.

```bash
pnpm --filter @shiva/coming-soon test
```

## Why plain HTML and a build script

Ten pages of text don't need a framework. The build is about 300 lines of TypeScript run directly by Node 22
(no compile step) plus one small, well-known package, `marked` (markdown to HTML, no dependencies of its own).
Astro or a Next.js static export would add hundreds of packages and a slower build for the same result.

The pages have no JavaScript, no tracking, and no outside fonts or images, so the security policy can allow
nothing but this site's own styles and icon.
