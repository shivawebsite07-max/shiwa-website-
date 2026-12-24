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
| `apps/backend` | Medusa backend (shop server and admin) |
| `apps/storefront` | Next.js shop that customers see |
| `packages/shared` | Small shared code for both apps |
| `docker-compose.dev.yml`, `scripts/dev.mjs` | Local Docker environment and the `pnpm dev:*` commands |
| `docs/evidence/` | Screenshots that prove a task works |

## How to start

What you need on your computer is in the Prompt Book, Task 1.0: Git, Node.js 22 (see `.nvmrc`), pnpm, Docker
Desktop (give it at least 6 GB of memory) and Claude Code. On Windows, keep this folder inside WSL2.

Owner: follow `docs/owner-setup.md` step by step.

Start the whole shop on your computer (the first time takes a few minutes):
```bash
pnpm install
```
Once per computer, switch off Medusa's usage reporting completely:
```bash
pnpm --filter @shiva/backend exec medusa telemetry --disable
```
```bash
pnpm dev:up
```
Then open:

| Address | What |
|---|---|
| http://localhost:8000 | The shop (storefront) |
| http://localhost:9000/app | The admin. Login: `admin@example.com` / `devpassword123` (fake, local only, set in `.env`) |
| http://localhost:8025 | Mailpit: every email the shop sends locally lands here, nothing goes out |

Everything runs in Docker and can only be reached from your own computer. The first `pnpm dev:up` creates `.env`
from `.env.example` (fake values) and fills the database with the base data (India region, INR prices, "Website"
channel, "Najafgarh store"). It is safe to run again.

To work on the next task, open Claude Code in this folder and paste the session opener (Prompt Book C.2)
followed by the task prompt.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev:up` | Starts Postgres, Redis, Mailpit, the backend and the shop; runs migrations and the base seed |
| `pnpm dev:down` | Stops everything. Your local data stays |
| `pnpm dev:reset` | Deletes all local data (asks you to type `yes` first). Then `pnpm dev:up` starts fresh |
| `pnpm db:migrate` | Runs database migrations (also done on every start) |
| `pnpm db:seed` | Adds the base data and the local admin login again (changes nothing if it is already there) |
| `pnpm storage:test` | Checks that photos can be saved, opened and deleted (on this computer, or in Cloudflare R2: `infra/cloudflare/README-2A.md` part 2) |
| `pnpm razorpay:check` | Checks the Razorpay test keys in `.env` with one ₹1 test order; no money moves |
| `pnpm razorpay:events` | Shows the last 20 messages that Razorpay sent to the shop, and what came out of them |
| `pnpm pincodes:import pincode.csv` | Loads all of India's pincodes; where to get the file: `docs/pincode-list.md` |
| `pnpm logs` | Shows live logs (`pnpm logs medusa` for one part). Stop with Ctrl+C |
| `pnpm check` | Type check and lint for all code |
| `pnpm build` | Builds both apps (the shop's build needs the backend running) |

Code changes show up straight away (hot reload). If they don't (some Windows setups), set `DEV_POLLING=true`
in `.env` and run `pnpm dev:up` again.

**Behind a company proxy?** If Docker can't download packages because of a proxy certificate, put the changes for
your machine in `docker-compose.dev.override.yml` (never committed). `pnpm dev:*` picks it up by itself.

Docs and catalogue checks (Python, no install needed):
```bash
python3 docs/tools/check_trace.py
```
```bash
python3 -m unittest discover -s docs/tools
```
```bash
python3 catalogue/tools/validate_catalogue.py catalogue/sample/products-dummy.csv --images catalogue/sample/images
```
```bash
python3 -m unittest discover -s catalogue/tools
```
Tests:

| Command | What it does |
|---|---|
| `pnpm test` | Fast tests of the code's logic (no database needed) |
| `pnpm test:integration` | Tests against the real database and Redis (run `pnpm dev:up` first) |
| `pnpm test:e2e` | Opens the shop in a phone-sized and a desktop browser and checks it (shop must be running) |
| `pnpm test:all` | All three, one after the other |

GitHub runs the checks and tests on every push and pull request (`.github/workflows/ci.yml`); the settings you
need to switch on once are in `docs/github-setup.md`. `pnpm audit:check` checks dependencies for known
security problems; accepted exceptions are in `audit-allowlist.json`, each with a reason and a review date.
`pnpm pins:check` checks that GitHub's tests use the same Postgres, Redis and Node versions as your computer.
Ask Claude before merging a Dependabot (update robot) pull request.

The first time, install the test browser:
```bash
pnpm --filter @shiva/storefront exec playwright install chromium
```
