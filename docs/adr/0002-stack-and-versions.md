# ADR 0002: Stack and pinned versions

Date: 21 Dec 2026 · Status: **accepted** · Phase 1 (Task 1.1 created it, Task 1.2 filled it in)
PRD: §7 (technology decision, full stack table), §8 (what runs on the server, "built to move"), §19 (maintainability)

> The Prompt Book calls this file "ADR-001". It is numbered 0002 because ADR 0001 (catalogue checker in Python)
> already existed from Phase 0. The money ADR (Task 1.4) is 0003 and the test-runner ADR is 0004.

## Context
The PRD fixes the stack (§7): TypeScript, Node.js 22 LTS, pnpm workspaces, Medusa v2 backend, Next.js App Router
storefront from Medusa's starter, PostgreSQL, Redis (+ BullMQ for our own jobs), Razorpay, Shiprocket, Meta WhatsApp
Cloud API, Resend or Brevo, Cloudflare R2, one Hostinger KVM VPS with Docker Compose and Caddy behind Cloudflare.
The PRD says to pin one Medusa version and upgrade about once a quarter, on staging first. Versions below were
checked on 21 Dec 2026 against the npm registry and what the official `create-medusa-app` produces, not taken
from the PRD.

## Decision
The repo was generated with the official scaffold
`npx create-medusa-app@2.25.1 shiwa --use-pnpm --with-nextjs-starter --skip-db --version 2.25.1`, then trimmed
(demo seeds removed, names changed to `@shiva/*`) and every dependency pinned to the exact installed version.

| Component | Exact version | Checked where | Why this version |
|---|---|---|---|
| Node.js | 22 LTS, `>=22.23.4 <23` (`.nvmrc` 22; 22.23.5 used) | `engines` of the scaffold | Medusa 2.25 asks for Node ≥ 22.23.4; PRD says 22 LTS |
| pnpm | 10.28.0 (`packageManager`) | scaffold | pnpm workspaces per PRD §7 |
| Turborepo | 2.10.12 | scaffold | The official scaffold is a Turborepo; kept to run tasks across apps |
| @medusajs/* (all) | 2.25.1 | npm `latest` on 21 Dec 2026 | Latest stable; PRD names v2.25 |
| Next.js | 16.5.1 | what the 2.25.1 starter ships | Keep the official starter's version (approved point 3) |
| React / React DOM | 19.3.1 | starter | Matches Next 16.5 |
| TypeScript | 6.0.3 | scaffold | |
| ESLint / Prettier | 9.39.5 / 3.9.6 | scaffold + approved | One shared Prettier config at the root |
| Zod | 4.6.7 | scaffold (backend) | Input validation, CLAUDE.md rule 8 |
| PostgreSQL | 17 (`postgres:17-alpine`, 17.12 tested) | Medusa needs PostgreSQL 15+; 17 is current stable | Newer major with long support; the PRD's "15" was a minimum from Medusa's guide |
| Redis | 7.4 (`redis:7.4-alpine`, 7.4.12 tested) | Docker Hub official image | Stable 7.x line; all four Medusa Redis modules connected to it in our test run |

**Note on Next.js:** the approved plan said 15.3.9, written from memory. The official 2.25.1 starter actually ships
Next 16.5.1 and React 19.3.1, so those are used, as point 3 of the approval says ("keep what the official starter
ships"). Next 16 warns that `middleware.ts` is now called `proxy.ts`; we keep the starter's file until a task
changes it, because the old name still works.

**Medusa infrastructure modules** (all from `@medusajs/medusa/*`, so no extra packages): Redis event bus (3
attempts, exponential backoff), Redis workflow engine, Redis locking provider, Redis caching provider, and the file
module with the S3 provider (Cloudflare R2, path-style) or the local provider (`FILE_STORAGE=local`, default).
`MEDUSA_WORKER_MODE` comes from the environment (default `shared`); the admin is off in worker mode.

Other choices:
- **Caching module is configured but needs `MEDUSA_FF_CACHING=true`**, a beta feature flag in 2.25. It stays off
  until it has been tested with our flows (Phase 2B performance work).
- **`@medusajs/cloud` plugin disabled** (we self-host). **Telemetry off:** `MEDUSA_DISABLE_TELEMETRY`,
  `NEXT_TELEMETRY_DISABLED` and `TURBO_TELEMETRY_DISABLED` are set by our scripts and CI. The Medusa CLI reads its
  flag from the shell before loading `.env`, so putting it in `.env` alone is not enough. The flag only stops new
  events being queued; events queued earlier on a machine are still sent unless Medusa's own per-machine switch is
  off: run `pnpm --filter @shiva/backend exec medusa telemetry --disable` once on each laptop (checked in
  `@medusajs/telemetry` 2.25.1). Docker containers and CI start with the flag set, so they never queue anything.
- **Install scripts:** pnpm only runs the install script of `@medusajs/telemetry`. The scripts of `@swc/core`,
  `esbuild`, `msgpackr-extract`, `protobufjs` and `unrs-resolver` stay blocked: they download or check native
  binaries that pnpm already installs through optional dependencies, and both apps build and run without them.
  Fewer install scripts means less supply-chain risk. Allow one in `pnpm-workspace.yaml` only if something breaks.
- **No payment provider until Razorpay (Phase 2A).** Medusa's built-in `pp_system_default` approves payments by
  itself, so with it any checkout would create an unpaid order (breaks CLAUDE.md rule 3). The seed leaves the India
  region without a provider and removes this one from older databases (found in the Phase 1 review).
- **Signing secrets:** in production the backend refuses `JWT_SECRET`/`COOKIE_SECRET` shorter than 32 characters or
  containing the fake markers used in `.env.example` and tests (`src/lib/env.ts`, `secretEnv`).
- **Strict TypeScript:** backend, storefront and `packages/shared` use `strict`, `noUncheckedIndexedAccess` and
  `noImplicitOverride`. **No exceptions were needed.** The starter needed 20 small fixes (mostly `?.` / `??` on
  array lookups) and 10 lint fixes. The storefront keeps the starter's lint rules that are set to "warn" (28 warnings).
- **The storefront build calls the backend** (the sitemap is generated at build time), so CI builds it with the
  backend running (Task 1.5).
- **Kept from the starter for now** (each removed or replaced in the task that touches it): Medusa's built-in
  product search index (`src/search`), the Stripe and Adyen payment UI code (replaced by Razorpay in Phase 6),
  and the starter's look and placeholder text (Phase 13). The UCP pages for shopping robots were removed on 23 Dec 2026:
  they let a link open a stranger's cart, and the PRD doesn't ask for them.
- **Medusa docs for this exact version** ship as `apps/backend/node_modules/@medusajs/<package>/AGENTS.md`. They are
  the first place to check for rule 14. The docs website is not reachable from Claude's cloud sessions; its source
  on GitHub is.

## Alternatives
- See PRD §7 "Options we compared" (Shopify, pure MERN, WordPress). Decisions 1 and 2 in `docs/decisions.md` chose
  custom code on Medusa v2 with PostgreSQL.
- Build the repo by hand instead of the scaffold: rejected, the scaffold is the documented, tested starting point.
- Downgrade to Next 15: rejected, the 2.25.1 starter is written and tested for 16.
- PostgreSQL 15 or 16: possible, but 17 is supported by Medusa and has a longer support life.
- Drop Turborepo for plain `pnpm -r`: possible later; kept because the scaffold depends on its task config.

## Consequences
- Every version is pinned exactly (no `^` or `~`, pnpm overrides included). Dependabot (Task 1.5) proposes
  upgrades; Medusa packages are grouped and never auto-merged. Upgrades go to staging first.
- Major versions are planned tasks, never bot pull requests: Dependabot ignores semver-major updates for npm,
  docker and docker-compose (added 21 Dec 2026 after pull requests #2–#4 were merged and reverted).
  `pnpm pins:check` (scripts/check-pins.mjs, run in CI) fails when the CI service images differ from
  docker-compose.dev.yml, when the dev Dockerfile's Node differs from `.nvmrc` (now exact: 22.23.5), or when
  Postgres, Redis or Node leave the pinned majors 17, 7 and 22. A planned major upgrade changes all of these files,
  `PINNED_MAJORS` in the script and this ADR together, and includes the database upgrade step (a Postgres major
  cannot read an older major's data files).
- CLAUDE.md rule 14: check the docs for the pinned version before using any API.
- The Docker images use the same majors (Task 1.3); production uses the same images (Phase 2B).
