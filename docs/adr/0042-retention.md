# ADR 0042: What goes by itself, and what stays 72 months

Date: 28 Dec 2026 · Status: accepted · Phase 8 (Task 8.3)
PRD: §19 (data retention), §20 (DPDP Act and Rules, CERT-In), AC-05, GL-06, T25; decision Q8. Finishes ADR 0017.

## Context
Since Phase 4 one list says how long each kind of data stays (`src/privacy/retention.ts`). Four entries still waited: guests' carts, invoices, PANs of large orders, and the server's logs. Visitors' cookie choices had no end. For the owner everything stands in `docs/privacy/retention.md`; a test compares it with the list.

## Decision
1. **Guests' carts:** 90 days after the last change of the cart, a piece or its address, email, customer and address go. The pieces stay for statistics. Then the guest that Medusa made for the email goes too, unless there is an order, a newer cart, or a yes to our offers. Carts of customers with an account go with the account.
2. **Lost replacement carts:** the shop notes on the cart which exchange it is for. If no return knows the cart a day later, it is deleted.
3. **Cookie choices of unknown browsers:** 12 months, then the banner asks again. The database lets go of exactly those rows; a customer's choice still can't be deleted, except with their account.
4. **Invoices, credit notes, their PDFs, the orders and PANs behind them:** 72 months from the due date of the year's annual return (section 36 of the CGST Act), which is 31 December after the year's end. For 2026-27: until 31 December 2033. Then the job **only tells the owner**, once a month. No code deletes an
   invoice, and the database refuses it.
5. **Logs:** the programs write to the server's own log program, journald, which deletes after 375 days. A file goes when its oldest line is that old, and a file holds one week, so each line stays at least 368 days. The settings are ready (`infra/server/journald-shiva-jewel.conf`), Task 2B.2 installs them.
6. **Every rule runs from the one list** and writes `retention_run` with its name and a number, never whose data it was. The jobs for logins and searches moved there.
7. **"Delete my data" and invoices (T25):** the search over all tables now finds the person in `invoice` only, with name and address and without email and phone.

## Alternatives
- Deleting guests' carts: simpler, but the shop couldn't see what people leave behind.
- Deleting invoices after 72 months by itself: an audit or appeal makes the time longer, and only a person knows that.
- A program of our own, or a paid service, for logs: journald is on every server and does this.

## Not verified
- 72 months and its first day: a CA must confirm them (Task 14.4). How much room a year of logs needs: look after a month on the server.

## Consequences
- An invoice from 2026-27 can go in January 2034 at the earliest. That needs a small program of its own, checked and approved (rule 16).
- The consent banner (Task 13.4) must ask again when the server no longer knows the browser's choice.
- Proof: `retention.spec.ts`, `privacy.spec.ts` ("T25", "daily clean-up"), `retention.test.ts`.
