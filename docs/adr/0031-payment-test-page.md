# ADR 0031: A test page to pay with test cards, never in the real shop

Date: 25 Dec 2026 (IST) · Status: accepted, temporary · Task 6.9
PRD: CO-06, CO-10, OP-04, T07, T09 to T12, T30, T32 by hand; carries out ADR 0024

## Decision
1. **`/dev/checkout-harness`** in the storefront (the shop adds the country: `/in/dev/…`). One page: cart, test address, total from the server, Pay, Razorpay's own `checkout.js`, the order, and the shop's records.
   Everything goes through the same routes as the real checkout; the page has no way around a check.
2. **Off unless `DEV_HARNESS=true`, and impossible in production.** Four locks: the page answers 404; `next build` and `next start` stop; the backend refuses to start (`assertNoTestPage`); its route
   `GET /store/dev/checkouts/:id` answers 404. A build that doesn't say which copy of the shop it is counts as production. `scripts/dev-harness.test.mjs` runs a real `next build` and expects it to fail.
3. **The records** (`src/checkout/test-page.ts`) are read with a fixed list of columns, only for one's own cart, and hold no name, phone, email or address.
4. **No way around login codes.** The task text asks for a test number that needs no code. It isn't needed: a guest pays without a code (CO-02). A door in the login that must stay shut in production is a risk without a use.
5. **`src/lib/data/payment.ts` is made for the real checkout too** (Task 13.3): start, report, status, finish.
6. **The cart that is being paid has its own cookie** (`_shiva_paying`, one hour, not readable by scripts). With only the cart's cookie, the second of two tabs couldn't report its payment: the first tab has forgotten the cart by then (T07, T30).
   When the customer began a new cart in the meantime, that one is kept.

## Alternatives
- The records through the admin API: needs the admin's login in the shop's page.
- An imitation of Razorpay's window: would prove our own idea of it. It is used only in the automatic browser test, for what we hand over.

## Proof
`test-page.spec.ts` (3), `dev-harness.test.mjs` (3), `live-key-guard.test.ts`, `e2e/checkout-harness.spec.ts` (cash order, cancelling, opening the window; phone and desktop). Production builds of both apps: the page is 404; as staging it opens.
Real orders were opened in Razorpay's test account from this page.

## Not verified
A payment in Razorpay's real window: `docs/payment-test-script.md`, by the owner. With it: the signature of the callback with the real secret, UPI in test mode.
