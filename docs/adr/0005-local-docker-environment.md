# ADR 0005: Local Docker environment

Date: 21 Dec 2026 · Status: **accepted** · Phase 1, Task 1.3
PRD: §8 (containers, "built to move"), §22 (environments). Decision 4 (local-first until Phase 2B).
(Numbers 0003 and 0004 are kept for the money and test-runner ADRs of Task 1.4.)

## Context
The owner is not a developer and may use Windows (WSL2), macOS or Linux. One command must start the whole shop the
same way everywhere, with the same Postgres and Redis versions as production, without leaking anything onto the network.

## Decision
- `docker-compose.dev.yml` runs Postgres 17.12, Redis 7.4.12, Mailpit 1.35.1 and a Node 22.23.5 dev image for the
  backend and storefront. Every image is pinned by tag **and digest**. Every port is bound to `127.0.0.1`.
- **The code is mounted from the laptop; installed packages are not.** `node_modules` folders, Medusa's `.medusa`,
  Next's `.next` and uploads live in Docker volumes. A one-off `deps` service runs `pnpm install --frozen-lockfile`
  before the apps start, so Linux binaries never mix with a Mac or Windows `node_modules`.
- **Non-root:** the apps run as uid 1000 (`node`), or as your own uid on Linux, so files they create are yours.
  Postgres and Redis drop to their own users; Mailpit runs as 1000.
- `pnpm dev:*` commands are one Node script (`scripts/dev.mjs`, no extra packages) so they behave the same on every
  OS. `dev:up` waits for the health checks, runs the idempotent seed, creates a fake local admin, and writes the
  storefront's publishable key into the gitignored `apps/storefront/.env.local`.
- Dev only: the backend runs migrations at every start. The storefront's server calls the backend at
  `http://medusa:9000` (`MEDUSA_BACKEND_INTERNAL_URL`); the browser uses `http://localhost:9000`.
- Admin hot reload uses the `HMR_PORT` / `HMR_BIND_HOST` settings read by `@medusajs/admin-bundler` 2.25.1
  (checked in the installed code), on port 5173.
- `next-env.d.ts` is gitignored (Next writes different content in dev and build); `typecheck` runs `next typegen`.
- An optional, gitignored `docker-compose.dev.override.yml` holds machine-only changes (for example a proxy certificate).

## Alternatives
- Run Node on the laptop and only databases in Docker: fewer moving parts, but Node versions and native modules then
  differ per machine. Still possible: `apps/*/.env.example` documents it.
- Bash or Make scripts: don't work on plain Windows.
- Postgres init in a `.sql` file: blocked by the `*.sql` ignore rule that keeps dumps out of the public repo, so a shell script.

## Consequences
- First start takes a few minutes (image build + install); later starts take about a minute.
- A new workspace package needs a new `node_modules` volume in the compose file.
- Memory limits (Postgres 512 MB, Redis 256 MB, backend 2 GB, storefront 1.5 GB, Mailpit 128 MB) fit Docker Desktop with 6 GB.
