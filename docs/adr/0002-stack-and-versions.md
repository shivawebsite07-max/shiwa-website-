# ADR 0002: Stack and pinned versions

Date: 21 Dec 2026 · Status: **proposed: placeholder until Task 1.2** · Phase 1 (Task 1.1 creates it, Task 1.2 fills it in)
PRD: §7 (technology decision, full stack table), §8 (what runs on the server, "built to move"), §19 (maintainability)

> The Prompt Book calls this file "ADR-001". It is numbered 0002 because ADR 0001 (catalogue checker in Python)
> already existed from Phase 0. Later ADRs follow on from here (the money ADR in Task 1.4 becomes 0003).

## Context
The PRD fixes the stack (§7): TypeScript, Node.js 22 LTS, pnpm workspaces, Medusa v2 backend, Next.js App Router
storefront from Medusa's starter, PostgreSQL, Redis (+ BullMQ for our own jobs), Razorpay, Shiprocket, Meta WhatsApp
Cloud API, Resend or Brevo, Cloudflare R2, one Hostinger KVM VPS with Docker Compose and Caddy behind Cloudflare.
The PRD says to pin one Medusa version and upgrade about once a quarter, on staging first (§7, "an honest note").
The PRD mentions v2.25 as the latest at the time of writing and PostgreSQL 15 from Medusa's Docker guide; both must
be checked against the official docs and releases when Task 1.2 runs, not taken from the PRD.

## Decision (to fill in during Task 1.2)
| Component | Exact version | Checked where and when | Why this version |
|---|---|---|---|
| Node.js | 22 LTS (`.nvmrc`) | | |
| pnpm | | | |
| @medusajs/* packages | | | |
| Next.js | | | |
| React | | | |
| TypeScript | | | |
| PostgreSQL (major) | | | |
| Redis | | | |

Exceptions to strict TypeScript settings needed by Medusa's tooling: _to record in Task 1.2._

## Alternatives
See PRD §7 "Options we compared" (Shopify, pure MERN, WordPress). Decisions 1 and 2 in `docs/decisions.md` chose
custom code on Medusa v2 with PostgreSQL. Version alternatives: _to record in Task 1.2._

## Consequences
- Every version is pinned exactly (no `^` or `~`). Renovate/Dependabot (Task 1.5) proposes upgrades; Medusa
  upgrades are grouped and never auto-merged.
- CLAUDE.md rule 14: check the docs for the pinned version before using any API.
