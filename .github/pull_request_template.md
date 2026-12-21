## What and why

<!-- One or two sentences in plain language. Which Prompt Book task? -->

Requirement IDs: <!-- e.g. CO-03, PL-02, T07 (or "none: foundation") -->

## Checklist

- [ ] Tests added or updated, and they pass (`pnpm test`, `pnpm test:integration`; `pnpm test:e2e` if pages changed)
- [ ] Money, stock, payment, refund or login changes have unit **and** integration tests (CLAUDE.md rule 17)
- [ ] `docs/requirements-trace.md` and `PROGRESS.md` updated with the requirement IDs
- [ ] Database migrations (if any) reviewed, with constraints for the rules they protect (rules 5 and 16)
- [ ] No secrets, `.env` files, real customer data or exports in the diff (the repo is public, rule 11)
- [ ] Every new setting is in `.env.example` with a fake value and a comment
- [ ] External APIs checked against the official docs for the version we use (rule 14)
- [ ] New dependencies were approved (rule 15)
- [ ] An ADR is written for any non-obvious decision

## How to check it

<!-- Steps or screenshots the owner can follow -->
