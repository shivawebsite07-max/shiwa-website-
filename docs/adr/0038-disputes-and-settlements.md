# ADR 0038: Disputes, the evidence pack and Razorpay's payouts

Date: 27 Dec 2026 · Status: accepted, corrected by ADR 0039 (refunds and disputes at the same payment) · Task 7.5
PRD: §10 ("Ledger vs Razorpay settlement report"), §11 ("Chargebacks and payment disputes", gateway fees). Extends ADR 0026, 0029, 0034, 0035 and 0037.

## Context
A customer can ask their bank to take a payment back, for up to several months. Razorpay tells us, sets a last day for the answer, and takes the money when we lose. If the shop refunds the same payment meanwhile, the customer gets the money twice. And Razorpay pays out
less than customers pay: fees, the GST on them, refunds and lost disputes are taken off. The books are only right when these are in them.

## Decision
1. **A message only says "look at this dispute".** The shop asks Razorpay for it, one question at a time for each dispute, and writes down how it is now (`payment_dispute`). So messages may come twice, late, or never: every night the whole list is compared (`disputes`).
2. **Disputed money is set aside** in `payment_balance.disputed_paise`, in the same sum as refunds. The database refuses to give back more than was paid, whoever asks. A refund that was agreed waits, and goes on by itself when we win.
   Was a part refunded before, only the rest is set aside.
3. **"Fraud" and "retrieval" are only questions of the bank.** There a refund is a good answer, so nothing is set aside.
4. **The ledger follows what Razorpay has taken** (`amount_deducted`), not the status: `dispute_debit` when it grows, `dispute_reversal` when it shrinks. That also covers disputes for which Razorpay takes the money on the first day. "Won" counts as
   nothing taken. Each movement is written once.
5. **The owner answers the bank** in Razorpay's dashboard, never the shop. Alerts: on a new dispute, when the bank wants more, at the end, and every morning from three days before the last day.
6. **Evidence pack:** `GET /admin/order-ops/:id/evidence`, for the owner. A ZIP with one page (order, buyer, payment, packing, history, messages, returns, refunds) and the photos and videos of the parcel. Made on demand, sent piece by piece, saved nowhere, and
   every download is in the log. The page is HTML, because the shop has no PDF maker yet; the browser saves it as a PDF, which Razorpay takes.
7. **Payouts:** every night the lines of each day that is over are read (`settlement_item`, never changed), and two days again. A night that failed is made up for. `fee` contains the GST (`tax`), so the ledger gets `gateway_fee = fee - tax` and `gateway_fee_gst = tax`,
   once per line.
8. **Compared line by line:** a payment and a refund with their ledger rows, a dispute's line with what we have booked for it, and the payout with amount and fee. A refund whose message never came is asked for first. What is left over becomes an open point in the list that
   exists already (`checkout_exception`), and the owner gets one alert. So does money that wasn't paid out after 10 days (only with live keys: test money is never paid out).
9. **While a dispute runs,** the order counts as open for "Delete my data", and its photos stay.

## Alternatives
- Send the answer through Razorpay's API: possible, but a wrong file can't be taken back, and a person must read the case anyway.
- Block refunds only in the code: a second worker or a later change could go past it.
- Take the fees from each payment instead of the payout: they are only final when the money is paid out, and the payout is what the bank shows.
- A PDF package now: Task 8.1 chooses one for invoices.

## Not verified
- The test account has no disputes and no payouts, so everything here is built from Razorpay's documentation of 27 Dec 2026. The first real payout in live mode shows whether it is right (Task 2B.2, 14).
- How a line looks that gives disputed money back. We expect an "adjustment" with the dispute's id. Anything else becomes an open point, never a silent mistake.
- Whether `amount_deducted` goes back to 0 after a win. We count a won dispute as nothing taken.

## Consequences
- A lost dispute is a cost in the ledger and in the accountant's sheet. The order's own status doesn't change.
- Courier proof and tracking (Task 9.3), the invoice (Task 8.1) and the customer's own messages (Task 10.2) are still missing in the pack.

## Proof
`disputes.spec.ts`, `settlements.spec.ts`, `src/reconciliation/__tests__/settlements.test.ts`, `src/lib/__tests__/zip.test.ts`, `src/lib/razorpay/__tests__/razorpay.test.ts`.
