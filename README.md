# shiwa-website-

Online store for **Shiva Jewel** (imitation / fashion jewellery, Najafgarh, New Delhi).
Custom build: Medusa v2 backend + Next.js storefront + PostgreSQL + Redis, built in phases with Claude Code
from the Prompt Book. The requirements are in the PRD (v2.1).

> This repository is **public** (owner's choice), but the code is not open source: see `LICENSE`.
> Never commit keys, `.env` files, customer data, exports, invoices or bank details (CLAUDE.md rule 11).

## Where things live

| Where | What |
|---|---|
| `CLAUDE.md` | Rules every Claude session must follow. Read it first |
| `PROGRESS.md` | Current phase, what is done, what is next, open questions, owner actions |
| `docs/decisions.md` | Business decisions and setting defaults (agreed 21 Dec 2026) |
| `docs/prd/` | PRD v2.1: the PDF (source of truth) plus one searchable text file per section |
| `docs/prompt-book/` | Build phases, milestones and the Claude prompt for each task |
| `docs/requirements-trace.md` | Every PRD requirement and test: status, where it is built, which test proves it |
| `docs/adr/` | Technical decision records (one page each) |
| `docs/tools/` | Small checks for the docs (requirement trace) |
| `content/policies/` | Policy page drafts (for lawyer review) |
| `docs/whatsapp-templates.md` | WhatsApp message templates for Meta |
| `catalogue/` | Product sheet template, instructions, checker, dummy products |

## How to start

Today there is no app to run yet: Phase 1 is building it (Tasks 1.2 to 1.5 add the Medusa backend, the storefront,
Docker, tests and CI). What you need on your computer is listed in the Prompt Book, Task 1.0: Git, Node.js 22
(see `.nvmrc`), pnpm, Docker and Claude Code.

To work on the next task, open Claude Code in this folder and paste the session opener (Prompt Book C.2)
followed by the task prompt.

## Commands (current)

Check that the requirement trace lists every PRD requirement and test:
```bash
python3 docs/tools/check_trace.py
```
Run the tests of the docs tools:
```bash
python3 -m unittest discover -s docs/tools
```
Check a product sheet:
```bash
python3 catalogue/tools/validate_catalogue.py catalogue/sample/products-dummy.csv --images catalogue/sample/images
```
Run the catalogue checker's tests:
```bash
python3 -m unittest discover -s catalogue/tools
```
App commands (`pnpm dev:up`, `pnpm test`, `pnpm check`, …) arrive in Tasks 1.2 to 1.5.
