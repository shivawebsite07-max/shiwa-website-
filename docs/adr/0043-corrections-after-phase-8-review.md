# ADR 0043: Corrections after the review of Phase 8

Date: 28 Dec 2026 · Status: accepted · review of Tasks 8.1 to 8.3 (Prompt Book C.5)
PRD: AD-05, OP-03, AD-10, §15, §20, T15, T20, rules 4 and 5. Changes ADR 0030, 0038, 0040 and 0041 where they differ.

## Context

The review found 15 points, none critical (`docs/reviews/phase-8-review.md`). The owner decided to correct all of them.

## Decision

1. **A number and its date belong together.** Whoever takes a number first waits for the one before (a lock in the database until that transaction ends), and only then looks at the clock (`inTurn()` in `src/orders/books.ts`). So a later number never has an earlier date, and the ranges of two months can't overlap.
2. **Goodwill, then everything comes back.** Goodwill leaves the GST of the sale alone, because nothing came back. When later the rest goes back and nothing of the sale is left, the last credit note is worth the whole rest of the invoice **with** that goodwill, so none of its GST stays declared.
   `credit_note.goodwill_before_paise` says how much of the note had been paid before; the PDF shows both, and what is paid back now. As money each rupee still counts once: the database compares `total − goodwill before` with the invoice. A CA must confirm this (14.4, point 19).
3. **What fails again and again rests** (`src/lib/rest-list.ts`): after the third failure 1, 2, 4 … minutes, at most an hour. Otherwise 100 documents that can't be written would keep all later ones waiting, because the oldest come first. Only in memory; after a restart everything is tried at once.
4. **Two jobs at once:** the second waits for the first, sees the invoice and says nothing.
5. **E-way bill:** one rule in one place (`src/invoicing/eway.ts`). An invoice says it for good; before that (a cash order that isn't packed) the order's total is compared with the setting. It stands on the order, in the list of orders, in the answer for packing and at the top of Medusa's order page, and the owner gets a message when the order comes in.
   Packing isn't stopped, because the bill is made on a website of the government and the shop can't check it.
6. **Refunds from Razorpay's dashboard** are taken into the sheet "refunds" from the ledger. Their credit note still counts as goodwill, unless the order is cancelled or came back undelivered: only a person knows why somebody pressed that button. The owner's message says so now.
7. **The accountant's email:** a month that failed until the next one was due is sent first. ADR 0041 said "never sent twice"; that can't be promised, because the server can stop between sending and writing it down. Rather twice than never.
8. **Evidence for a bank** has the saved PDF, the one that the customer has. Only when there is none, or the storage doesn't answer, is it drawn again.
9. **After a backup was brought back** the shop would give numbers a second time that customers hold already. `pnpm invoices:continue <last number>` raises the counter, never lowers it, and leaves out 1,000 at most (runbook 13). A gap can be explained to the accountant, a double number can't.
   The sheet "documents-issued" has the column "Missing", which is 0 in every other case. The rule of the database that refuses this is switched off only inside that one transaction.
10. **`/admin/tax-documents` and its export are the owner's** (`ownerOnly`, which refuses the staff from Task 11.1 on). One document stays open to the staff: they print the invoice for the parcel.
11. **Long amounts** are printed smaller, so they stay on one line.

## Alternatives

- For 2: a second credit note only for the GST. It would be a paper without money, and the customer would have three.
- For 2: lowering the GST with every goodwill. A setting does that already; without a CA the careful way is the standard.
- For 5: refusing to pack without the number of the e-way bill. Phase 9 books the parcels; a field for the number can come there (Task 9.2).
- For 9: a safety distance after every restart. It would make gaps in normal times, which the law doesn't want.

## Consequences

- All invoices wait for one lock, not only those of one financial year. In practice that is the same: they waited for the row of their year before.
- After a longer failure of the database it can take up to an hour until the last missing invoice is written. A restart of the backend does it at once.
- A new migration, `Migration20261228190000`: one column, and the rule for credit notes with another sum. Notes from before have 0.
- Proof: `review-phase8.spec.ts` (R1 to R19), `rest-list.test.ts`, `pdf.test.ts`, `tax-documents.spec.ts`.
