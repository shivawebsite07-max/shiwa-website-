# ADR 0034: The money ledger, and what each payment still holds

Date: 27 Dec 2026 · Status: accepted · Task 7.1
PRD: §10 (database health), §11 (ledger, refunds), §18, AD-16, T36. Extends ADR 0028 (table `money_ledger`) and 0029 (regular checks).

## Context
Task 6.5 made the table `money_ledger` with one kind of row, "payment captured", and only for payments that became an order. Refunds, cash from couriers, fees, store credit and disputes need the whole set, and Razorpay's settlements
can only be compared with a ledger that also has the payments that came twice, too late or for no order.

## Decision
1. **One table, rows are only added.** The old table was extended, not replaced. A trigger refuses every UPDATE, DELETE and TRUNCATE. A mistake is corrected with a row the other way that names the first one (`reverses`); the
   database checks that it takes back exactly that row, once, with a reason.
2. **Every kind has one direction** (`src/ledger/types.ts`, and the same as a CHECK). Amounts are above zero. "+" is money that is ours or will be, "-" money that leaves. Rows of different kinds are never added up blindly:
   `cod_remitted` only lowers what the courier owes, and store credit has its own sum.
3. **(kind, reference) is unique.** The reference is the id that somebody else gave the movement: Razorpay's payment or refund id, the bank's number (UTR), the key of an adjustment. Writing it a second time does nothing.
4. **A payment is in the ledger as soon as it is saved** (`savePayment()`), in the same transaction, whatever becomes of it: accepted, double, late, sold out, wrong amount, for no order. Other currencies aren't, they stay an open
   point for a person (T33).
5. **`payment_balance` says what a payment still holds:** paid, on its way back, sent back, given as store credit. A CHECK refuses more than was paid, whoever asks at the same moment (T36). What was paid can't be changed, and what
   went back can't be taken back. Only `LedgerService` changes it, together with the ledger row.
6. **Cash is a payment too:** `cod:<order id>`, written when the order becomes "delivered", with the total of the order's snapshot. So the same rules protect money that is given back for a cash order (Task 7.3).
7. **Cash from couriers:** the owner records what was paid out (`POST /admin/ledger/cod-remittances`, all orders of the list or none; Task 9.3 does it from Shiprocket's list). Every night the shop looks for orders delivered more than
   10 days ago (setting `cod.cod_remittance_days`) whose cash isn't complete, and tells the owner.
8. **A row belongs to the month in which it was written.** So a month that the accountant has received never changes. The sheet shows both dates, and has no names, phones or addresses.
9. **What happened before** is added once after the migrations (`src/migration-scripts/ledger-before-task-7-1.ts`).

## Alternatives
- Taking the rights to change the table away from the shop's database user (the task's text asks for it "if the setup allows"). Today the shop connects as an administrator, for whom that has no effect. The trigger protects now; the
  restricted user comes with the server (Task 2B.2).
- Double-entry bookkeeping: right for an accounting program. The CA has one; the shop needs to know what it owes and is owed per order.
- Working out the balance by adding up rows each time: two refunds at the same moment would both see enough money.

## Consequences
- An administrator of the database could still switch the trigger off. Until 2B.2 that is anyone with the shop's database password.
- Refunds that the owner marks as sent by hand are now written too, and can't be more than the payment.
- Corrections of a payment, a refund or store credit aren't possible with "reverse": they need an adjustment with a reason, or a refund.

## Proof
`ledger.spec.ts`; `confirm.spec.ts` (T33: also a payment that fits nothing is in the ledger), `late-payments.spec.ts`, `phase6-mixed.spec.ts` (random actions: every captured payment is in the ledger with its full amount).
