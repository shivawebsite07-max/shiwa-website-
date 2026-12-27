# Phase 8 gate: GST invoices, credit notes and compliance data

28 Dec 2026, Prompt Book C.4, second run, code of commit `70281f9`, after the corrections (ADR 0043). The owner merged exactly this version into `main` (merge `1f26cf2`, pull request 25).

**Verdict: GATE PASSED.** Four points can only be proven later; each stands below with the task that does it.

**Read this too:** the chat that built the phase also reviewed, corrected and judged it. The Prompt Book prefers a new chat. Before real money is used, a new chat should read `src/invoicing` once more (`docs/later.md`, "Phase 8, whole phase").

## The first run

The same day, commit `dfefb4e`: **failed.** The accountant's sheet "refunds" left out refunds from Razorpay's dashboard, the staff didn't see that a parcel needs an e-way bill, one browser test was red, and seven debts weren't written down. All of that is corrected, and the 12 small findings too (`phase-8-review.md`, "Corrections").

## The list

Tests without a folder are in `apps/backend/integration-tests/http`. They run against a real Postgres and Redis. R1 to R19 are in `review-phase8.spec.ts`.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Numbers without gaps per financial year, at most 16 characters, given in the step that confirms the order; many at once | PASS | `invoices.spec.ts` "AD-05: 100 confirmations at once give 1 to 100 …", "a new financial year begins at midnight in India on 1 April", "rule 5: nobody changes or deletes an invoice, invents one, or takes a number without one"; R1 with 30 real payments; R13: the numbers follow the dates over midnight. `SJ/26-27/000001` has 15 characters |
| 2 | Invoice PDF with seller, GSTIN, buyer, place of supply, HSN, taxable value, CGST and SGST or IGST, words; made by a job; only for its customer | PASS / NOT TESTABLE YET: Cloudflare's real storage (2B.2), by email (10.1) | `pdf.test.ts` (6 tests); `invoices.spec.ts` "T15, OP-03: …"; `tax-documents.spec.ts` "OP-03: the PDF is made once, and opens only for its customer and the staff, for ten minutes"; `ownership.spec.ts` "T34 …"; in a real browser on phone and desktop: `invoice.spec.ts` |
| 3 | Credit notes with numbers of their own, for refunds and returns, linked to the invoice | PASS | `credit-notes.spec.ts` (9 tests), `credit.test.ts` (300 random orders); R3 to R6, R8, R12, R14 to R16 |
| 4 | Every month: sales by state and rate, HSN summary, credit notes, list of invoices | PASS, with the sheet "refunds" of Task 8.2 | `tax-documents.spec.ts` "AD-05, AD-10: the sheets of a month agree with each other and name nobody"; R7, R14 |
| 5 | E-way bill flag above ₹50,000; COD and PAN on the invoice | PASS | R9: on the order, in the list, before packing, by message to the owner, also for a cash order without an invoice; `invoices.spec.ts` "OP-03: a cash order gets its invoice when it is packed …"; `build.test.ts` |
| 6 | Deletion runs every day and is logged; the invoice stays when a person is deleted (T25) | PASS / NOT TESTABLE YET: logs of the real server (2B.2) | `retention.spec.ts` (5 tests, "every rule runs on real tables and writes down only how many"); `privacy.spec.ts` "T25: …" |

The fourth point that can't be tested yet: numbers after a real backup was brought back (2B.5). R18 proves the command, not the whole way.

## The checks

- **GitHub, commit `70281f9`.** Run 52184983872 (without browser tests) and run 52184986282 (with them): **every part green.**
- Unit tests: 1,177 of 1,177 (909, 196 and 72; `money.ts` at 100%). Database tests: 610 of 610. Browser tests: 26 passed, 2 left out because they need Razorpay's keys. Type check, both builds, secret scan, version pins and the audit of packages passed. ESLint: no errors.
- The run before (`c8fcdb0`) had one red test: `credit-notes.spec.ts` "goodwill gets a credit note …" still expected the old behaviour of finding 5. Its expectation was changed and made stricter: money and GST are checked separately now.
- **The records:** `check_trace.py` 137 requirements and 42 tests, `check_later.py` 14 notes in the code, all listed.
- **Not done:** the database changes of this phase on a copy of the owner's local database. Docker is stopped since the crash of 28 Dec 2026. They ran on an empty database in every test run.

## Requirements of this phase that aren't "done + tested"

Each waits for a later task, none for this phase.

| ID | State | Why | Finished by |
|---|---|---|---|
| AD-05 | in progress | A CA must look at it | 14.4 |
| OP-03 | in progress | The invoice isn't in the email yet; final look | 10.1, 13 |
| AD-10 | in progress | Only the GST part belongs to this phase. The other reports come later | 11 |
| AC-05, T25 | in progress | Proven as an API; the page is missing | 13, 14 |
| GL-06 | in progress | Choices are stored and end after 12 months; the banner is missing | 13 |
| CO-16 | in progress | PAN works. Form 97 waits for the CA (Q16) | 13, 14.4 |
| T15, T20 | in progress | Both pass. The PRD wants them once more before launch | 14 |

## Shortcuts and debts

| Risk | What | In `docs/later.md` |
|---|---|---|
| **High before launch** | No CA has seen the invoices, and an invoice can't be changed afterwards | 14.4, 22 points |
| **High before launch** | Every staff login counts as the owner, also for the page GST invoices. The line `ownerOnly` is there now, but refuses nobody yet | 11.1 |
| **High before launch** | There is no backup yet. The way back after one is written (runbook 13) and its command is tested, not the whole way. Order numbers have the same question, and nothing is built for them | 2B.5 |
| Medium | The private storage for invoices has only been a folder so far | 2B.2 |
| Medium | Invoices aren't sent by email yet | 10.1 |
| Medium | A wrong name on an invoice can't be corrected; the CA must say what the customer gets | 14.4, point 21 |
| Medium | Only the chat that wrote this code has looked at it | "Phase 8, whole phase" |
| Low | A refund made in Razorpay's dashboard counts as goodwill, also when a piece came back. The owner's message says so | ADR 0043, 6; no work planned |
| Low | A credit note after 30 November of the next financial year can't lower the GST any more; the shop doesn't look at the date | 14.4, point 20 |
| Low | Names in scripts other than Latin and Hindi are printed with question marks | "No task yet" |

Nothing that `docs/later.md` lists for Phase 8 is still open.

## What must be corrected

Nothing.
