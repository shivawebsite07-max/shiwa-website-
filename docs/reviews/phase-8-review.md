# Phase 8: review of invoices, credit notes and old data (Prompt Book C.5)

28 Dec 2026, code of commit `dfefb4e`. C.5 asks for an audit only, so nothing was corrected during it. **The owner then decided to correct all 15 findings. That is done** (ADR 0043); see "Corrections" below.

**Not an independent reviewer:** the chat that built Phase 8 did this review too. Another chat may still find more. The shop isn't live and has only test keys.

How it was done: every file of the phase was read again with the questions of C.5, then 16 new tests tried what the older tests leave out. They ran against a real Postgres and Redis on GitHub (run 52180915771, on a branch only for the review): **11 passed, 5 failed.** Each of the 5 showed one finding below. Since the corrections all of them are in the branch of the phase, `apps/backend/integration-tests/http/review-phase8.spec.ts`.

**No blocker and no critical finding.** Nobody can pay less, get an order without paying, get money twice, or see somebody else's invoice. No number is missing or double. Every invoice and credit note that was tried had the right amounts and the right GST, except finding 5.

## Findings

Paths are below `apps/backend/src`, lines are those of `dfefb4e`.

| # | Severity | What happens | Where | Test | What would cure it |
|---|---|---|---|---|---|
| 1 | Major | **The accountant's sheet "refunds" leaves out refunds that somebody made in Razorpay's dashboard.** The credit note is written and the GST sheets are right, but the money that went back isn't in the list. With one refund of ₹33 the sheet says ₹0.00 | `invoicing/exports.ts:263` reads only our own requests | R7 | Take them from the ledger too |
| 2 | Major | **Nobody is told that a parcel needs an e-way bill.** PRD §20 wants admin to flag such orders. The shop knows it, but says so only on the PDF and in one column of a sheet; the staff who pack don't see it. A parcel above ₹50,000 could leave without the paper | `needs_eway_bill` is missing in `orders/for-staff.ts` and in admin | R9 | Show it on the order and at packing, and tell the owner |
| 3 | Major (a test, not the shop) | **One browser test is red on GitHub.** The shop holds the third order to the same address within a day for a check, which is right. All browser tests use one address, so the order of `invoice.spec.ts` was held and couldn't be packed. A red run hides the next real fault | `apps/storefront/e2e/invoice.spec.ts:23` | run 52177544412 | The test releases the order, as the staff would |
| 4 | Minor | When two minute jobs run at the same time on an order without an invoice, one writes it and the other sends the alert "An order has no invoice yet", though it is there. Needs two rare things at once | `invoicing/issue.ts:157` | R2 | Look again before the alert |
| 5 | Minor | ₹100 goodwill is paid, then the whole order comes back. All the money is with the customer again, but the GST in the ₹100 (₹2.91) stays declared. The shop pays a little too much tax, never too little | `invoicing/credit-notes.ts:248` | R6 | The last credit note takes the rest of the GST; ask the CA |
| 6 | Minor | Two orders are paid in the same second around midnight at the end of a month. The later one can get the smaller number, so the ranges "from – to" of two months overlap in the sheet of document numbers | `checkout/finish-order.ts:163`: the time is taken before the number | R13 | Take the time when the number is given |
| 7 | Minor | A refund made in the dashboard for an order that isn't cancelled always counts as goodwill and never lowers the GST, also when a piece came back. The owner gets an alert about the refund, but isn't told this | `invoicing/credit-notes.ts:76` | read only | Say it in the alert; the way through our own refunds is right |
| 8 | Minor | The monthly email to the accountant (switched off): if the server stops right after sending, it is sent a second time; ADR 0041 says "never". If it fails for a whole month, that month is never sent later | `invoicing/monthly-mail.ts:33`, `:64` | read only | Correct the ADR, and send older months too |
| 9 | Minor | The routes of the page GST invoices don't have the line `ownerOnly`, which other pages about money have. Today it makes no difference, because every staff login counts as the owner until Task 11.1. Then staff could still open them | `api/middlewares.ts:197` | read only | One line for each route |
| 10 | Minor | Runbook 12 tells the owner to complete a missing name or address in admin. The shop has closed that on purpose, so it can't be done. It can hardly happen, because nobody can pay without an address | `docs/runbooks/12-invoice-missing.md` | R10 | Correct the runbook |
| 11 | Minor now, **high after launch** | After a backup is brought back, the shop gives numbers again that customers already have on their invoices. No runbook says so | nowhere written down | none | Runbook of Task 14.4: raise the counter before the shop opens |
| 12 | Minor | 100 credit notes (or 200 invoices) that can't be written would keep all later ones waiting, because the oldest are always tried first | `invoicing/credit-notes.ts:86`, `issue.ts:148` | read only | Try the failed ones less often |
| 13 | Minor | The evidence for a bank dispute draws the invoice again instead of taking the saved PDF. If the look changes one day, the bank gets another page than the customer. Numbers and amounts are the same | `disputes/evidence.ts:162` | read only | Take the saved file first |
| 14 | Minor | Records: PRD §15 has the invoice of a cash order at "Confirmed", ours comes when it is packed. That stands in ADR 0040, not in `docs/decisions.md`. T09, T34 and TR-01 in the tracker still speak of the invoice as future. `docs/later.md` says that the next free ADR is 0040; it is 0043 | `docs/` | read only | Correct them |
| 15 | Look only | On invoices with one line above about ₹6.9 lakh, or a discount above ₹1 lakh, an amount goes onto a second line in its column. Everything can be read | `invoicing/pdf.ts` | 180 PDFs drawn | Smaller print for long amounts |

## Corrections

| # | What was done | Proof |
|---|---|---|
| 1 | The sheet "refunds" takes refunds from the dashboard out of the ledger, with their credit note and Razorpay's number | R7 |
| 2 | The order, the list of orders, the answer for packing and the top of Medusa's order page show the flag, also for a cash order that has no invoice yet. The owner gets a message when the order comes in. Packing isn't stopped, because the shop can't check a bill that is made on a website of the government | R9 |
| 3 | The browser test releases the held order as the staff would. The shop's check wasn't touched | `invoice.spec.ts` in the run with browser tests |
| 4 | The second job waits for the first, sees the invoice and says nothing | R2 |
| 5 | The last credit note takes the goodwill in, so no GST stays declared. The PDF shows what had been paid before. **A CA must confirm it** (14.4, point 19) | R6, R14, `pdf.test.ts` |
| 6 | The time is taken when the number is given. R13 was written anew as a real race: the second order waits for its number over midnight | R13 |
| 7 | The owner's message says that the refund counts as goodwill, and what to do if a piece came back. **The rule itself stays:** nobody but a person knows why the button in the dashboard was pressed | R7 |
| 8 | A month that failed until the next one is due is sent first. ADR 0041 no longer promises "never twice", because nobody can | `tax-documents.spec.ts` "AD-05: the accountant gets last month once …" |
| 9 | The page and its export go through `ownerOnly`. **That refuses nobody yet:** every staff login counts as the owner until Task 11.1 | read only |
| 10 | Runbook 12 corrected | none |
| 11 | `pnpm invoices:continue`, runbook 13, and a column "Missing" in the sheet of document numbers. **Not tried with a real backup:** there is no server yet (2B.5) | R18 |
| 12 | After the third failure a document rests, at most an hour, and the others go on | R17, `rest-list.test.ts` |
| 13 | The saved PDF is taken; a new one is drawn only when there is none or the storage doesn't answer | R19 |
| 14 | Decisions, tracker and `docs/later.md` corrected | `check_trace.py`, `check_later.py` |
| 15 | Long amounts are printed smaller and stay on one line | `pdf.test.ts` "long amounts stay on one line …" |

Three expectations changed on purpose, because they described the old behaviour. None became weaker:
- R6 and `credit-notes.spec.ts` "goodwill gets a credit note but leaves the GST alone …": the last credit note is now worth the whole rest of the invoice with the goodwill. Both tests check the money (never more than the invoice) and the GST (exactly the invoice's) separately now.
- R13 is a real race instead of two given times.

## Tried, and right

- **Numbers:** 30 real payments at the same moment, each told to the shop twice: numbers 1 to 30, one invoice for each, with the right amount (R1). Older tests: 100 at once with some that fail; the change of the financial year at midnight in India.
- **Exchange:** a credit note for the old piece, an own invoice for the new one, paid with the value of the old one (R3).
- **Cash order that comes back:** the credit note is written when the bank transfer is done, not before (R4).
- **Three pieces in two returns:** each piece once; the ₹99 for the pickup that are kept stay taxed (R5). The shop also refused the tag of a piece that had come back before.
- **Parcel that nobody took,** paid online, and in cash with store credit: together exactly the invoice, GST included (R8).
- **Coupon, gift wrap and store credit in one order to another state,** then two returns; and the same as a refused cash parcel (R15).
- **Ten orders with a random story** (pieces given back, goodwill, refunds from the dashboard, cancelled): after every step invoices, credit notes, money and the sheets were compared (R14).
- **Above ₹2 lakh:** the invoice says that a PAN is there, never which one (first part of R9). **Other billing state:** the delivery address decides the GST (R11).
- **Invoice comes late and the order is already cancelled:** first the invoice, then its credit note (R12). Three minute jobs at once write each credit note once (R16).
- **Staff can't move an order to another state** after it was placed, so the kind of GST can't become wrong (R10).
- **Somebody else's invoice** answers 404 and is logged; a link ends after 10 minutes (`tax-documents.spec.ts`, `ownership.spec.ts`).
- **Input, SQL, logs:** every new route refuses unknown fields, values never get into the text of an SQL command, no names or PANs in logs or sheets.
- **180 PDFs** with 1 to 45 lines, very long names, Hindi and amounts up to ₹99,99,999: nothing cut off, nothing on top of each other, no empty page. Tried on the computer only, not kept as a test.

## Weak tests

- The older test with 100 confirmations uses copies of an order, not real payments. R1 closes that.
- No older test had exchanges, a cash order that was paid back, or coupon, gift wrap and store credit together with invoices. R3, R4 and R15 close that. The 16 tests are in the branch of the phase now, with three more (R17 to R19).
