# ADR 0006: Phase 2A choices · static coming-soon site, Gmail SMTP, `/hooks`-only tunnel gate, monitoring

Date: 21 Dec 2026 · Status: accepted · Phase 2A (Tasks 2A.1–2A.5)
PRD: §8, §9 (Sentry · UptimeRobot), §12 (logs, PII), §19 (uptime, monitoring and alerts), §20 (KYC), §21;
GL-05, CP-04 (content), AD-12 (owner alerts, part)

## Context
- No domain until just before launch (owner, 21 Dec 2026). Payment and Meta reviewers still need a public site
  with the policy pages, and webhooks must reach the laptop.
- Owner chose free Google (Gmail) SMTP for email; a sending domain comes later.
- Monitoring must run on free plans (PRD §9): Sentry free (5,000 errors a month), UptimeRobot free, a free
  Telegram bot for owner alerts. The repo is public and logs must never carry personal data (rule 10).
- Versions checked in the installed packages: marked 18.4.2, nodemailer 10.6.7, @sentry/node and
  @sentry/nextjs 11.28.0 (`NodeOptions`, `DataCollection`, `ExhaustiveDataCollection`), Medusa 2.25.1
  (`instrumentation.ts` `register()`, `defineMiddlewares({ errorHandler })`, `getHttpResponseFromError`,
  `MigrationScriptsMigrator`), cloudflared 2026.12.2 and caddy 2.11.9 images pinned by digest. Telegram's
  docs site was blocked from the build machine; field names were read in Telegram's official Bot API server
  source (github.com/tdlib/telegram-bot-api).

## Decision
1. **Coming-soon site:** plain HTML built by a ~300-line TypeScript script run by Node 22 (no compile step) from
   `content/site.json` and `content/policies/*.md`, with `marked`. Cloudflare Pages, `*.pages.dev` address.
   A live (`main`) build refuses while any `[DUMMY]` value is left.
2. **Email:** nodemailer over SMTP. Mailpit on the laptop by default; Gmail (`smtp.gmail.com`, app password)
   when configured. Remote hosts must authenticate over TLS.
3. **Tunnel:** a Cloudflare quick tunnel (no domain needed) pointed at a Caddy gate that forwards only
   `^/hooks/[a-z0-9-]+$` (case-sensitive) to Medusa and answers 404 for everything else. `pnpm tunnel:up`
   probes the gate (11 cases, including `..`, encoded `..` and upper case) and stops the tunnel if anything
   leaks. Allowed only with `APP_ENV=development`; a live-key guard stops the backend on development and
   staging if a live payment key is configured.
4. **Health:** Medusa's own `GET /health` (liveness); our `GET /health/ready` (database, Redis, pending
   migration scripts, 503 on failure, no error text in the answer); storefront `GET /api/health`.
5. **Sentry:** on staging/production only (dev needs `SENTRY_ENABLED=true`). Every automatic data category off,
   checked at compile time against `ExhaustiveDataCollection`, plus our own scrubber in `beforeSend` and
   `beforeBreadcrumb`. Backend reports only errors that become 5xx answers. Release = git commit.
6. **Scrubber in two places:** `packages/shared/src/scrub.ts` is the source. The backend compiles to CommonJS
   and cannot load the TypeScript-only shared package at run time, so it keeps a byte-identical copy in
   `apps/backend/src/lib/scrub.ts`; a backend unit test fails if the copies differ.
   *Added 25 Dec 2026 (audit, finding 5):* Medusa writes whole errors into the log, and the database driver repeats the statement
   with every value. `medusa-config.ts` therefore gives Medusa our own `logger` (`src/lib/safe-logger.ts`, a filter in front of
   Medusa's), so its own error handler, event queue and jobs are covered too. The scrubber removes statements also for Sentry. For
   the log it leaves ids and web addresses readable (`scrubLogText`). The answers to visitors are unchanged.
7. **Owner alerts:** a small Telegram client (plain `fetch`), three levels, per-incident rate limit and an
   hourly cap, never throws, token never in results or logs.

## Alternatives
- Astro / Next.js static export for the coming-soon site: hundreds of packages for ten text pages.
- Resend or Brevo for email now: needs a domain to send properly; Gmail is free and enough until launch.
- Connecting the domain early for a named tunnel: against the owner's plan; the quick tunnel is enough for
  test webhooks (the URL changes each start, which is acceptable for testing).
- cloudflared ingress rules alone instead of the Caddy gate: path rules in cloudflared are regex on the raw
  path and harder to test; the gate is a few lines, testable locally without Cloudflare.
- Building `@shiva/shared` to JavaScript so the backend can import it: adds a build step and watch mode to the
  Docker dev setup for one file. Revisit if more backend code needs the shared package.
- Sentry's `withSentryConfig` (source-map upload): needs an auth token in the build; deferred to Phase 12.
- Owner alerts by email or WhatsApp: email is slower to notice; WhatsApp business messages cost money and need
  templates. PRD §14 names a free Telegram bot.

## Consequences
- The coming-soon site cannot go live until Q6, Q7 and Q11 are answered (by design).
- The quick-tunnel URL must be re-pasted into test dashboards each time; part 10 of
  `infra/cloudflare/README-2A.md` switches to a fixed `dev-api.<domain>` tunnel.
- Gmail limits sending (about 500 a day) and shows a gmail.com sender; move to a domain sender before launch.
- Alert rate limits live in process memory until the BullMQ queue exists (TODO in `telegram.ts`, Phase 5);
  expired incidents are forgotten so memory stays small. The gate also caps webhook bodies at 1 MB.
- Browser errors in Sentry have minified stack traces until source maps are uploaded (Phase 12).
- Proof: `live-key-guard.test.ts`, `email.test.ts`, `email.int.test.ts`, `health.test.ts`,
  `integration-tests/http/health-and-hooks.spec.ts`, `scripts/tunnel-lib.test.mjs`, `sentry.test.ts`,
  `telegram.test.ts`, `packages/shared` scrub and sentry-config tests, coming-soon tests, `e2e/smoke.spec.ts`.
