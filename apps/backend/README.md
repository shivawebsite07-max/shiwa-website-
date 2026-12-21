# Shiva Jewel backend (Medusa 2.25.1)

The shop's server: products, stock, carts, orders, the admin dashboard and (later) Razorpay, Shiprocket,
WhatsApp and email. Project rules are in the repo's `CLAUDE.md`; versions in `docs/adr/0002-stack-and-versions.md`.

- `medusa-config.ts`: modules and settings, read from environment variables (see `.env.example`).
- `src/lib/`: our own shared code (`env.ts` reads settings; `money.ts` arrives in Task 1.4).
- `src/scripts/seed-base.ts`: idempotent base data (India region, INR, Website channel, Najafgarh store).
- `src/api/`, `src/workflows/`, `src/modules/`, `src/subscribers/`, `src/jobs/`: Medusa customisations.

Normally started with Docker from the repo root (`pnpm dev:up`, Task 1.3). Without Docker:

```bash
cp .env.example .env
MEDUSA_DISABLE_TELEMETRY=true pnpm exec medusa db:migrate
MEDUSA_DISABLE_TELEMETRY=true pnpm exec medusa exec ./src/scripts/seed-base.ts
MEDUSA_DISABLE_TELEMETRY=true pnpm dev
```

Medusa's own docs for this exact version ship inside the installed packages:
`apps/backend/node_modules/@medusajs/<package>/AGENTS.md` (checked before using any Medusa API, CLAUDE.md rule 14).
