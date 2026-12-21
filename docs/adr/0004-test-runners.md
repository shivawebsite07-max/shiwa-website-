# ADR 0004: Test runners (Vitest and Medusa's Jest runner)

Date: 21 Dec 2026 · Status: **accepted** (owner approved "as recommended", 21 Dec 2026) · Phase 1, Task 1.4
PRD: §22 (types of testing). CLAUDE.md rule 17.

## Context
CLAUDE.md said "Vitest (unit + integration)". Medusa's official integration test tools
(`@medusajs/test-utils` 2.25.1: `medusaIntegrationTestRunner`, `moduleIntegrationTestRunner`) are built on Jest
(checked in the installed package and its docs). Rewriting them for Vitest would mean maintaining our own copy of
Medusa's test bootstrapping.

## Decision
| What | Runner | Where | Command |
|---|---|---|---|
| Unit tests (backend, `packages/shared`) | Vitest 5.1.2 + v8 coverage | `src/**/*.test.ts`, `tests/**/*.test.ts` | `pnpm test` |
| Our own database tests (raw SQL, races) | Vitest, project "integration" | `**/*.int.test.ts` | `pnpm test:integration` |
| Medusa app tests (HTTP, workflows, seed) | Jest 29 + `@medusajs/test-utils` (official) | `apps/backend/integration-tests/http/*.spec.ts` | `pnpm test:integration` |
| Browser tests | Playwright 1.66.1, Pixel 7 + desktop | `apps/storefront/e2e/` | `pnpm test:e2e` |

- Unit tests can't reach the network: msw is on with `onUnhandledFrame: "error"`.
- Integration tests use the real Postgres 17 and Redis 7.4 from `pnpm dev:up`. Medusa's runner makes a throwaway
  database per file and restores it before each test; it needs `DB_HOST=localhost` (with any other host name it
  turns on SSL). Our own DB tests use the `medusa_test` database, one throwaway schema per file. Redis tests use
  database 1, not the dev database 0.
- Coverage thresholds: `money.ts` 100% (all four measures); `packages/shared` 100%.

## Alternatives
- Jest for everything: works, but slower and clumsier with TypeScript/ESM than Vitest for our own code.
- Vitest for everything with a home-made Medusa bootstrap: fragile across Medusa upgrades.

## Consequences
- Two runners to know. `describe/it/expect` look the same in both; Jest files are `*.spec.ts` under
  `integration-tests/`, Vitest files are `*.test.ts`.
- When Medusa upgrades, its integration runner comes with it (grouped Dependabot update, Task 1.5).
