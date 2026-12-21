# shiwa-website-

Online store for **Shiva Jewel** (imitation jewellery, Najafgarh, New Delhi).
Custom build: Medusa v2 + Next.js + PostgreSQL + Redis. Built in phases from the Prompt Book.

| Where | What |
|---|---|
| `CLAUDE.md` | Rules Claude must follow when building this project |
| `PROGRESS.md` | What is done, what is next, open questions |
| `docs/decisions.md` | Business decisions and setting defaults (agreed 21 Dec 2026) |
| `docs/prd/` | PRD v2.1 (the requirements) |
| `docs/prompt-book/` | Build phases, milestones and Claude prompts |
| `docs/requirements-trace.md` | Which PRD requirement is done, where, and which test proves it |
| `docs/adr/` | Technical decision records |
| `content/policies/` | Policy page drafts (for lawyer review) |
| `docs/whatsapp-templates.md` | WhatsApp message templates for Meta |
| `catalogue/` | Product sheet template, instructions, checker, dummy products |

## Commands (current)
Check a product sheet:
```bash
python3 catalogue/tools/validate_catalogue.py catalogue/sample/products-dummy.csv --images catalogue/sample/images
```
Run the checker's tests:
```bash
python3 -m unittest discover -s catalogue/tools
```
App commands (`pnpm dev:up`, `pnpm test`, …) arrive in Phase 1.
