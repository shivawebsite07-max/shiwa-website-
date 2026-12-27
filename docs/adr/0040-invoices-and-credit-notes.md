# ADR 0040: GST invoices and credit notes that never change

Date: 28 Dec 2026 · Status: accepted · Phase 8 (Task 8.1)
PRD: AD-05, OP-03, §18, §20 (GST), T15, T20; CLAUDE.md rules 1, 4, 5. Extends ADR 0019, 0023, 0028, 0030, 0035 to 0039. Changed in points 5 and 8 by ADR 0043.

## Context
GST law asks for an invoice for every sale and a credit note when a sale is taken back in full or in part. Numbers must follow each other without a gap in each financial year, with at most 16 characters (rule 46 of the CGST Rules). Since Phase 6 every confirmed order takes a number in the
same step in which it is confirmed (`invoice_number`); the invoice itself was missing. There is no CA yet: what is chosen here stands on the list for the launch gate (`docs/later.md`, Task 14.4).

## Decision
1. **An invoice is a copy, not a view.** `invoice` and `invoice_line` hold seller, buyer, state, HSN code, rate and every amount as they were. Triggers refuse any change and deletion. If an order, the shop's address or a customer changes or is erased later, the invoice stays as it was.
2. **Amounts come from the order's snapshot** (`checkout_attempt.snapshot.gst`), the same lines that the customer saw before paying. Nothing is worked out again. The database checks that the lines add up to the invoice.
3. **When:** an online order when its payment is confirmed, in the same transaction. A cash order when it is packed. A counter sale gets none here: the shop's own bill book is used.
4. **Whoever has paid gets the order.** Can the invoice not be written, only that part is undone (a savepoint), and no number is lost. The minute job tries again and tells the owner (runbook 12). Without an invoice nothing is packed. The same job wrote the invoices of orders from before this task.
5. **Numbers:** `SJ/26-27/000001` and `CN/26-27/000001`, counted per financial year in Indian time by a row that is locked until the transaction ends. A trigger refuses an order with a number that no invoice uses.
6. **A credit note is worth exactly what goes back.** The ₹99 for a pickup that are kept stay taxed. An order that was paid in two ways gets one note for each part. The amount is spread over the lines of the invoice; what earlier notes took is taken into account, so all notes together never exceed the invoice, in any line.
7. **Who gets one:** every finished refund of an order that has an invoice (also one made in Razorpay's dashboard), and a cash parcel that was refused at the door. **Who gets none:** money that came twice or too late, because it was never a sale; and a lost dispute, because the sale stands.
8. **Goodwill** gets a credit note without lowering the GST: it isn't a return of goods or a lower price agreed in the invoice. The setting `goodwill_reduces_gst` changes that.
9. **Found by a question, not by a message.** The minute job asks "which refund has no note?", so nothing is lost when the server stops. `credit_note.source` is unique: two workers can't write two.
10. **The state must be known before paying.** Without it nobody can say whether CGST and SGST or IGST is right, so `pay` answers 409 `address_needed`.
11. **PAN:** the invoice only says that the shop has one, never which.
12. **Seller:** name, address and GSTIN are in Shop settings (GST invoices) and are checked (check digit). A change counts for new invoices only.

## Alternatives
- A number when the PDF is made: a failed PDF would leave a gap, or an order without a number.
- A sequence of Postgres: it leaves gaps when a transaction fails.
- Cancelling an invoice when an unpacked order is cancelled: GST knows no "cancelled" invoice for a paid sale without e-invoicing; invoice and full credit note show both steps.
- Stopping the payment when the invoice fails: the customer has paid, and Razorpay would send the money back for a fault of ours.

## Consequences
- Medusa runs a migration only once per **name**, over all modules together. Two with the same name meant that one silently never ran. A test now refuses that (`migration-names.test.ts`).
- "Delete my data" waits until every order has its invoice, because name and address come from the order (ADR 0017).
- Proof: `invoices.spec.ts` (100 at the same moment give 1 to 100; change of the year; Delhi and another state), `credit-notes.spec.ts`, `credit.test.ts` (300 random orders and refunds), `build.test.ts`, `words.test.ts`.
