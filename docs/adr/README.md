# Architecture decision records

One file per non-obvious technical decision (CLAUDE.md, "How to work"). Copy `0000-template.md`, take the next
number, keep it to one page. Never rewrite an accepted ADR: write a new one that supersedes it.

| ADR | Title | Status |
|---|---|---|
| [0000](0000-template.md) | Template | n/a |
| [0001](0001-catalogue-precheck-in-python.md) | Catalogue pre-check written in Python (stdlib only) | accepted |
| [0002](0002-stack-and-versions.md) | Stack and pinned versions | accepted (Task 1.2) |
| [0003](0003-money-representation-and-rounding.md) | Money representation and rounding | accepted (Task 1.4) |
| [0004](0004-test-runners.md) | Test runners (Vitest and Medusa's Jest runner) | accepted (Task 1.4) |
| [0005](0005-local-docker-environment.md) | Local Docker environment | accepted (Task 1.3) |
| [0006](0006-phase-2a-edge-email-monitoring.md) | Phase 2A: static coming-soon site, Gmail SMTP, `/hooks`-only tunnel gate, monitoring | accepted (Phase 2A) |
| [0007](0007-jewellery-module.md) | Jewellery details in their own Medusa module | accepted (Task 3.1) |
| [0008](0008-listing-index.md) | Listings from our own index and route | accepted (Tasks 3.2, 3.5) |
| [0009](0009-codes-redirects-import.md) | Product codes, redirects and the catalogue import | accepted (Tasks 3.2, 3.3) |
| [0010](0010-price-history.md) | Price history and the prior price | accepted (Task 3.4) |
| [0011](0011-search-on-postgres.md) | Search on PostgreSQL behind a SearchProvider | accepted (Task 3.6) |
| [0012](0012-photo-storage-r2.md) | Photo storage on Cloudflare R2 | accepted (Tasks 1.2, 3.3) |
| [0013](0013-messages.md) | Messages to customers: queue, log, channels | accepted (Task 4.1) |
| [0014](0014-login-with-a-code.md) | Login with a code, sessions, shop settings | accepted (Task 4.2) |
| [0015](0015-ownership-guard.md) | Who may open what: ownership guard, order pass | accepted (Task 4.3) |
| [0016](0016-addresses-and-pincodes.md) | Addresses checked on the server, pincodes from India Post's list | accepted (Task 4.4) |
| [0017](0017-privacy.md) | Consent records, "Delete my data", how long data is kept | accepted (Task 4.5) |
| [0018](0018-shop-settings.md) | Shop settings, emergency switches, cache and change history | accepted (Task 5.1) |
| [0019](0019-gst.md) | GST on every line: CGST + SGST or IGST, rounding, extra charges | accepted (Task 5.2), CA to confirm |
| [0020](0020-delivery.md) | Delivery options, fees and dates | accepted (Task 5.3) |
| [0021](0021-cod-and-pan-rules.md) | Cash on delivery, PAN and orders to check by hand | accepted (Task 5.4), CA to confirm Form 97 |
| [0022](0022-offers.md) | Coupons and the saving for paying online | accepted (Task 5.5) |
| [0023](0023-one-correct-total.md) | One correct total | accepted (Task 5.6) |
| [0024](0024-checkout-hold-confirmation.md) | Checkout, stock hold and confirmation of an order | accepted (Task 6.1); not yet read by an independent reviewer, the owner moved that to after Phase 6 |
| [0025](0025-razorpay-provider.md) | Razorpay provider: own small client, attempts to pay, what its test account really does | accepted (Task 6.2) |
| [0026](0026-payment-webhooks.md) | Razorpay's webhooks: check, save, answer, work later | accepted (Task 6.3) |
| [0027](0027-stock-holds.md) | Stock holds: pieces set aside while somebody pays, and the snapshot of what they pay for | accepted (Task 6.4) |
| [0028](0028-order-confirmation.md) | From a payment to an order, the status of an order, money that goes back | accepted (Tasks 6.5, 6.6) |
| [0029](0029-reconciliation.md) | Regular checks against Razorpay and of the stock; which system runs jobs | accepted (Task 6.7) |
| [0030](0030-cash-cancel-counter.md) | Cash orders, cancelling before packing, sales across the counter | accepted (Task 6.8) |
| [0031](0031-payment-test-page.md) | A test page to pay with test cards, never in the real shop | accepted, temporary (Task 6.9) |
| [0032](0032-corrections-after-phase-6-review.md) | What the review of Phase 6 changed: discounts checked twice, late payments, limits for cash orders | accepted (after Phase 6) |
| [0033](0033-corrections-after-second-audit.md) | What the second audit of Phases 1 to 5 changed: coupons and old totals in late payments, the last pieces, odd requests | accepted (26 Dec 2026) |
| [0034](0034-money-ledger.md) | The money ledger, and what each payment still holds | accepted (Task 7.1) |
| [0035](0035-refunds.md) | Refunds that are sent once, and only by the shop | accepted (Task 7.2) |
| [0036](0036-store-credit-and-cash-payouts.md) | Store credit, and money back for cash orders | accepted (Task 7.3) |
| [0037](0037-returns-and-packing-proof.md) | Returns that can't be faked, and the packing record | accepted (Task 7.4) |
| [0038](0038-disputes-and-settlements.md) | Disputes, the evidence pack and Razorpay's payouts | accepted (Task 7.5) |
| [0039](0039-corrections-after-phase-7-review.md) | Corrections after the review of Phase 7 | accepted |
| [0040](0040-invoices-and-credit-notes.md) | GST invoices and credit notes that never change | accepted (Task 8.1) |
| [0041](0041-invoice-files-and-exports.md) | PDFs of invoices, who may open them, and the monthly files | accepted (Task 8.2) |
| [0042](0042-retention.md) | What goes by itself, and what stays 72 months | accepted (Task 8.3) |
| [0043](0043-corrections-after-phase-8-review.md) | Corrections after the review of Phase 8 | accepted |

Note: the Prompt Book names these "ADR-001 stack" and "ADR-002 money". Because 0001 was already used in Phase 0,
the stack ADR is 0002 and the money ADR (Task 1.4) will be 0003 and the test-runner ADR 0004.
