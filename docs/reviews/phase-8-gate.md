# Phase 8 gate: GST invoices, credit notes and compliance data

28 Dec 2026, Prompt Book C.4, code of commit `dfefb4e`, after the review of the same day (`phase-8-review.md`).

**Verdict: GATE FAILED.** Three things must be corrected first; they stand at the end. Invoices, credit notes, numbers and the deletion of old data work and are proven. Nothing was corrected during the gate, as C.4 asks.

**Read this too:** the chat that built the phase ran the gate. The Prompt Book prefers a new chat.

## The list

Tests without a folder are in `apps/backend/integration-tests/http`. They run against a real Postgres and Redis. R1 to R16 are the new tests of the review (`review-phase8.spec.ts` on the branch `claude/phase-8-review`, run 52180915771).

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Numbers without gaps per financial year, at most 16 characters, given in the step that confirms the order; many at once | PASS | `invoices.spec.ts` "AD-05: 100 confirmations at once give 1 to 100 …", "a new financial year begins at midnight in India on 1 April", "rule 5: nobody changes or deletes an invoice, invents one, or takes a number without one"; R1 with 30 real payments. `SJ/26-27/000001` has 15 characters |
| 2 | Invoice PDF with seller, GSTIN, buyer, place of supply, HSN, taxable value, CGST and SGST or IGST, words; made by a job; only for its customer | PASS / NOT TESTABLE YET: Cloudflare's real storage (2B.2), by email (10.1) | `pdf.test.ts`; `invoices.spec.ts` "T15, OP-03: …"; `tax-documents.spec.ts` "OP-03: the PDF is made once, and opens only for its customer and the staff, for ten minutes"; `ownership.spec.ts` "T34 …" |
| 3 | Credit notes with numbers of their own, for refunds and returns, linked to the invoice | PASS | `credit-notes.spec.ts` (9 tests), `credit.test.ts` (300 random orders); R3, R4, R5, R8, R12, R14, R15, R16 |
| 4 | Every month: sales by state and rate, HSN summary, credit notes, list of invoices | PASS for these four. **FAIL for the sheet "refunds"** of Task 8.2 | `tax-documents.spec.ts` "AD-05, AD-10: the sheets of a month agree with each other and name nobody"; R14. Refunds: R7 fails (finding 1) |
| 5 | E-way bill flag above ₹50,000; COD and PAN on the invoice | **FAIL: the staff don't see the flag.** COD and PAN: PASS | R9 fails at the flag (finding 2) after the part about the PAN has passed; `invoices.spec.ts` "OP-03: a cash order gets its invoice when it is packed …"; `build.test.ts` |
| 6 | Deletion runs every day and is logged; the invoice stays when a person is deleted (T25) | PASS / NOT TESTABLE YET: logs of the real server (2B.2) | `retention.spec.ts` (5 tests, "every rule runs on real tables and writes down only how many"); `privacy.spec.ts` "T25: …" |

## The checks

- **GitHub, commit `dfefb4e`.** Run 52177512307, without browser tests: everything green. Run 52177544412, with browser tests: everything green **except one browser test** (finding 3): 25 passed, 1 failed, 2 left out because they need Razorpay's keys.
- Unit tests: 1,174 of 1,174 (`money.ts` at 100%). Database tests: 591 of 591. Type check, both builds, secret scan, version pins and the audit of packages passed. ESLint: no errors.
- **The records:** `check_trace.py` 137 requirements and 42 tests, `check_later.py` 14 notes in the code, all listed.
- **Not done:** the database changes of this phase on a copy of the owner's local database. Docker is stopped since the crash of 28 Dec 2026. They ran on an empty database in every test run.

## Requirements of this phase that aren't "done + tested"

| ID | State | Why | Finished by |
|---|---|---|---|
| AD-05 | in progress | Findings 1 and 2; a CA must look at it | the corrections, 14.4 |
| OP-03 | in progress | The invoice isn't in the email yet; final look | 10.1, 13 |
| AD-10 | in progress | Only the GST part belongs to this phase. The other reports come later | 11 |
| AC-05, T25 | in progress | Proven as an API; the page is missing | 13, 14 |
| GL-06 | in progress | Choices are stored and end after 12 months; the banner is missing | 13 |
| CO-16 | in progress | PAN works. Form 97 waits for the CA (Q16) | 13, 14.4 |
| T15, T20 | in progress | Both pass. The PRD wants them once more before launch | 14 |

## Shortcuts and debts

| Risk | What | In `docs/later.md`? |
|---|---|---|
| **High before launch** | No CA has seen the invoices, and an invoice can't be changed afterwards | Yes, 14.4 (18 points) |
| **High before launch** | After a backup is brought back, invoice numbers can be given twice (finding 11) | **No** |
| **High before launch** | Every staff login counts as the owner; the page GST invoices lacks its line (finding 9) | Partly: 11.1 speaks of "export", not of this page |
| Medium | The private storage for invoices has only been a folder so far | Yes, 2B.2 |
| Medium | Invoices aren't sent by email yet | Yes, 10.1 |
| Medium | A wrong name on an invoice can't be corrected; the runbook only says "ask your CA" | **No** |
| Medium | Only the chat that wrote this code has looked at it | **No** |
| Low | Goodwill before a full return leaves some GST declared (finding 5); a credit note after 30 November of the next financial year can't lower the GST any more | **No**: two more points for the CA |
| Low | Names in scripts other than Latin and Hindi are printed with question marks | **No**, only in ADR 0041 |
| Low | Findings 4, 6, 7, 8, 12, 13, 15 | **No**: correct them, or list them |

`docs/later.md` has no line for Phase 8 that is still open.

## What must be corrected

1. The sheet "refunds" must have the refunds from Razorpay's dashboard (finding 1).
2. The staff must see that a parcel needs an e-way bill, on the order and before packing (finding 2).
3. The browser test must be green (finding 3).
4. Every "No" of the list above must be corrected or written into `docs/later.md`.

Then run the 16 tests and the whole GitHub check once more, and give the verdict again.
