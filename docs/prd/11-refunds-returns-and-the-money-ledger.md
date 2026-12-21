# Section 11 · Refunds, returns and the money ledger

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 23 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Refunds are where money leaves the business, so they get the strictest rules. Never refund twice. Never refund more than was paid. Never refund for a swapped piece. And always be able to explain every rupee.

### Refund lifecycle

1. **Requested:** By staff, or automatically (cancelled before dispatch, late or double payment).
2. **Approved:** By policy rules, or by a second person above the limit.
3. **Started:** Sent to Razorpay with its idempotency key.
4. **Completed:** Razorpay's refund webhook confirms it, and the customer is told.
5. **Failed → retried:** Retried automatically 3 times, then the owner gets an alert.

### Rules that make a double refund impossible

One request, one key. Each refund request gets an idempotency key when it's created, and every retry reuses that key. A double-click or a retry can't refund twice. A database rule: the refunds on a payment can never add up to more than the amount captured. While a refund is being sent, the server locks that payment. The button works once. The server calculates the refund amount from the order lines. Only the owner can enter a different amount, and must give a reason. Every refund appears in the ledger and in the audit log.

### Who can approve what

| Refund type | Started by | Approved by |
|---|---|---|
| Automatic: cancelled before dispatch, a late or double payment | System | No approval needed. The owner sees a daily list. |
| Return after QC passed, up to the limit (₹2,500 suggested, decision 13) | Order manager | Order manager, with the QC record attached |
| Above the limit, without QC, partial or goodwill | Order manager | Owner or partner, who must be a different person from the requester |
| COD refund to a bank account or UPI ID | Order manager | Owner, always, after the account check |

### The money ledger

Every movement of money is a new row in an append-only ledger. Amounts are never edited in place. A mistake is fixed with a correcting row. This keeps the accounts, GST filing and payment disputes simple, and the accountant gets a monthly export.

| Ledger entry | Written when |
|---|---|
| Payment captured (+) | Razorpay's verified webhook arrives |
| Gateway fee and GST on the fee (−) | The daily settlement report is imported |
| COD to be collected (+) and COD remitted | A COD order is delivered, and Shiprocket's remittance arrives |
| Shipping and COD charges (−) | The Shiprocket invoice is imported |
| Refund (−) | Razorpay confirms the refund, or the owner records a manual bank or UPI payout |
| Store credit issued or used | A return is settled, or credit is used at checkout |
| Adjustment (±) | Owner only, with a written reason |

### Returns that can't be faked

A real risk with jewellery is a customer returning a cheaper look-alike instead of the piece we sent. Imitation pieces have no HUID or certificate, so we use cheap checks that work just as well:

- **At packing (AD-19)**
  - A numbered tamper tag on every piece (printed serial tags, for example "SJ 104233")
  - Weight recorded to 0.1 g
  - Photos of the piece and of the sealed parcel with its label
  - A short phone video for orders above ₹2,000
  - All of it saved against the order
- **When a return arrives (AD-20)**
  - The tag is present, intact and has the same number
  - The weight matches within a set tolerance (for example
  - ±0.5 g)
  - The photos match; damage claims need the customer's unboxing video
  - If any check fails, there's no refund. The piece goes back to the customer with photos and a reason.

### COD refunds

1. Store credit is offered first. It's instant and free.
2. Refund to a UPI ID, after checking that the name on the UPI ID matches the customer.
3. Bank transfer, after a "penny-drop" check confirms the account and name. Razorpay and Cashfree both offer this check for a small fee per check.

At launch, the owner pays COD refunds manually from the business bank account after the check, and records the UTR number in admin, so there's no extra software cost. Switch to automated payouts (RazorpayX or Cashfree Payouts) when volume justifies it. Bank details are collected through a secure form, never in a WhatsApp chat, and deleted after the refund.

### Show the policy before payment

Next to the Pay button, the customer sees the return window, what can't be returned (earrings for hygiene, and customised or made-to-order pieces) and the exchange terms. No surprises after payment.

### Chargebacks and payment disputes

A customer can dispute a card or UPI payment with their bank. Razorpay then notifies us and sets a deadline to respond. Admin builds the evidence pack automatically: the invoice, the courier's delivery proof, the packing photos or video, the tracking history and the customer's messages. The owner submits it before the deadline. Each dispute and its outcome is recorded in the ledger.
