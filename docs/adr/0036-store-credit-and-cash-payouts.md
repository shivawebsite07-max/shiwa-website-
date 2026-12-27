# ADR 0036: Store credit, and money back for cash orders

Date: 27 Dec 2026 · Status: accepted, corrected by ADR 0039 (who may say that a name matches) · Task 7.3
PRD: §11 (COD money back), §12, §19 (bank details), RX-05, decisions 10 and Q3. Extends ADR 0017, 0024, 0027, 0034 and 0035.

## Context
Razorpay can only send back money that it has. A cash order needs another way: store credit, or a UPI or bank transfer that the owner makes by hand. Store credit must be usable at the checkout, and nobody may use the same rupee twice.

## Decision
1. **Store credit is a way of paying, not a discount.** The order costs the same, with the same GST and the same invoice; only what is left goes to Razorpay or the courier (`to_pay_paise`). A placeholder until the CA has said so (Task 8.1).
2. **One row per customer** (`store_credit_account`: given, used). The database refuses to use more than was given, and never lets either number get smaller. The movements are ledger rows (`store_credit_issued`, `store_credit_used`). Credit
   that paid for an order gets a `payment_balance` too (`credit:<order>`), so the rules of ADR 0034 limit what goes back.
3. **The customer only says "use it"** (`POST /store/carts/:id/store-credit { use }`). The server takes as much as possible. Less than ₹1 is never left over, because Razorpay takes no less.
4. **Kept while the payment runs** (`cart_store_credit`), like a coupon: whoever starts a payment locks the customer's row, so two carts can't both have it. No order after 15 minutes: free again. A payment that comes later claims it again; is it gone, there is no
   order and the money goes back (`credit_used`). It is used up in the transaction that makes the order count.
5. **Credit pays for everything:** Razorpay isn't asked, and the order is paid at once. Still an "online" order, so the saving for paying online stays.
6. **An order paid in two ways** gets two refund requests that belong together (`part_of`): one decision, one limit, two movements. First the credit comes back as credit, the rest as money. So credit can't be turned into money by sending pieces back.
7. **Cash orders:** after the approval the customer chooses in our own form (`/store/orders/:id/money-back`), with their login or with the pass that a guest gets for a code. Store credit is offered first and needs a login, because it belongs to an account.
8. **UPI ID or bank account:** encrypted with `DATA_ENCRYPTION_KEY` and tied to its refund (`src/lib/seal.ts`), shown only in part, in no alert, log or list. Only the owner can open it, and every look is noted. The owner compares the names, sends the money, and enters the
   bank's number (UTR). The ledger row, the end of the refund and the deletion of the account happen in one step. The nightly retention rule is the second lock.
9. **A UTR counts once.** Entered for a second refund it is refused: the usual mistake with money sent by hand.
10. **It never expires** (Q3). If the setting is changed, the new period counts only for credit given afterwards. What was used counts against the part that ends first.
11. **Deleting an account ends its credit.** The answer to "can I delete?" says how much that is, so the page can say so before the customer confirms (Task 13.4).

## Alternatives
- Store credit from Medusa: the installed version has none.
- Medusa's gift cards or a negative line: would change the taxable value.
- RazorpayX payouts and automatic account checks: a paid product with its own approval. The place for it is there (`accountCheck()` in `src/refunds/payout-account.ts`); today a person compares.

## Not known
Whether a UPI ID exists shows only when the money is sent. We check only how it is written.

## Consequences
- What the courier must collect is `checkout_attempt.amount_paise`, not the order's total (Task 9.2).
- Until Task 11.1 every staff login counts as the owner, also for opening an account.

## Proof
`store-credit.spec.ts`, `money-back.spec.ts`, `src/checkout/__tests__/store-credit.test.ts`, `src/refunds/__tests__/payout-account.test.ts`.
