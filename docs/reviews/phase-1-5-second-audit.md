# Phases 1 to 5: second gate (C.4) and independent review (C.5)

26 Dec 2026, `main` at commit `7f7c64b` (Phase 6 and the corrections of the first audit included). **Audit only: no shop code was changed.** New are this report and
test files whose names begin with `audit-`. They are in a separate copy (`~/shiva-audit`, branch `audit/phase-1-5-second`), not on GitHub. The shop isn't live, so nobody has lost money.

## Verdicts

| Phase | Verdict | What must be fixed |
|---|---|---|
| 1 · Foundation | **GATE PASSED** | Nothing. Task 1.0 only needs the owner's word |
| 2A · Cloudflare, email, tunnel | **GATE FAILED** (as before, the owner's choice) | The owner's steps in the table of Phase 2A. All code of this phase is done |
| 3 · Catalogue | **GATE PASSED** | Nothing that blocks. Findings 5, 6, 8, 10, 11, 16 are small |
| 4 · Customers and privacy | **GATE PASSED** | Nothing that blocks. Findings 3, 9, 15, 17 are small |
| 5 · Prices, coupons, delivery | **GATE FAILED** | Finding 1 (T35). Finding 2 belongs to the payments of Phase 6 and should be corrected with it |

## Findings of the review

"Proven" means shown by a test or by hand on a running copy. "Read" means seen in the code only. Paths are below `apps/backend/src` unless they begin with `storefront`.

| # | Severity | What happens | Where | Proof | Fix |
|---|---|---|---|---|---|
| 1 | **Critical** (T35, OF-01, AD-08) | **A coupon that works once can be used again and again.** Choose it, tap Pay, leave the window open, wait 15 minutes; do the same in the next cart. The coupon is free again after 15 minutes, but the first window can be paid for up to 60 minutes. Three carts, all three paid: three times 50% off (₹750 each) with a coupon that may be used once in all and once per customer | `offers/facts.ts:106-115` (`USES` counts `opening`, `active`, `confirming` and early-closed holds, not `expired`); ADR 0032 point 4 | Proven: `audit-coupon-once.spec.ts`, 2 of 2 fail (3 orders with the discount, should be 1) | Count holds that are `expired` too, until their order closes. A customer then can't move a coupon to a second cart for an hour instead of 15 minutes; taking it off the first cart and paying that one stays possible |
| 2 | **Major** (T33, decision 9) | **An old, lower price can be kept.** An unpaid order closes 60 minutes after Pay. But every new tap on Pay moves that end for the whole order, and the first window goes on working at its old price. Whoever taps Pay again within each hour can pay a sale price or an ended coupon hours or days later. It gets around the correction of "MAJOR 3" of the Phase 6 review, and makes finding 1 endless | `checkout/confirm-payment.ts:186-195` `startedTooLate` looks at the hold; `checkout/start-payment.ts:320` `reopen` moves it; `checkout/attempts.ts:115` finds replaced attempts too | Proven: `audit-old-price.spec.ts`, 2 of 2 fail (answer `confirmed`, should be `too_late`). [Razorpay's guide](https://razorpay.com/docs/developer-tools/integrations/standard-checkout): orders don't expire by themselves | Every attempt gets its own end: the last tap on Pay for **this** amount + 60 minutes |
| 3 | Minor | **Login on a second device during a payment.** The rule "a cart that is being paid for on another device stays as it is" no longer works since Phase 6. The pieces being paid for are copied into the second cart, and the first cart is marked as merged. After the payment they are still in the second cart, so the customer could buy them twice (only by paying again) | `auth/cart.ts:14-15,41` asks `cart_payment_collection`, which stays empty since `checkout/start-payment.ts:386-398` | Proven: `audit-login-cart.spec.ts`, 2 of 2 fail | Ask `checkout_hold` for a running payment |
| 4 | Minor | **One visitor can keep the last pieces for ever** without paying, by tapping Pay again after each 15 minutes. The limit of 3 open payments doesn't count the own cart, and a cart can hold many pieces | `checkout/holds.ts:101-118`, `checkout/start-payment.ts` `setAside` | Proven: 5 taps in a row for the same last piece, each after its time was over, all accepted | After the second time, wait some minutes before the same person gets the same pieces again; or an alert for the owner |
| 5 | Minor, before launch | **The product page promises what the shop doesn't do:** "3-5 business days at your pick up location" and "Just return your product and we'll refund your money. No questions asked". Decision 12 says: exchange or store credit within 7 days, refund only for damaged or wrong pieces | `storefront/src/modules/products/components/product-tabs/index.tsx:85,105-106` | Seen in the shop | Take the tab out, or link to the policies. Task 13.2 rebuilds the page, but `docs/later.md` doesn't name these sentences |
| 6 | Minor | **"Add to cart" that is refused says nothing.** If the piece has just sold out, the button goes on loading and no message appears | `storefront/src/modules/products/components/product-actions/index.tsx:110-122` | Seen: the button says "Loading..." for ever | Catch the refusal, show its text, stop the button |
| 7 | Minor | **Refusals in the cart lose their text in the live version.** A changed quantity that is refused shows the text of a thrown error; Next.js replaces such texts by a general one in production | `storefront/src/modules/cart/components/item/index.tsx:28-42` | Seen: the customer reads "Minified React error #441; visit https://react.dev/errors/441 ..." | Give the text back as an answer instead of throwing it |
| 8 | Minor | An import writes the stock number of the sheet. A piece sold in the seconds between reading and writing is added back, but only when the sheet changes that number | `workflows/catalogue/save-catalogue-product.ts:317` | Read, not proven | Write the difference instead of the number, inside the lock on the stock |
| 9 | Minor | On an order in admin, the boxes "Gift wrap" and "Buyer's PAN" stay away without a word when they can't be loaded. Staff could pack a gift without wrap | `admin/widgets/order-gift-wrap.tsx:9`, `order-tax-identity.tsx:15` | Read | Show the error, as the other pages do |
| 10 | Minor | The admin page Redirects shows the newest 200 and doesn't say that there are more | `admin/routes/redirects/page.tsx:17` | Read | Pages, or a search field |
| 11 | Minor | Three free texts of a product aren't searched for wrong "gold" and "silver" claims (rule 19): base metal, care notes, own disclosure line. Name, set contents and Google texts are | `modules/jewellery/validation.ts` | Read | The same check for all texts |
| 12 | Minor | Notes in the code without the name of their task, against our own rule | `storefront/src/lib/data/cart.ts:345`, `cart/components/item/index.tsx:43,82`, `common/components/ui/index.tsx:13`, `account/layout.tsx:2,17`; `search/product.ts:115-119` | Read | Name the task, or remove them |
| 13 | Minor | Leftovers of the starter that point to `localhost:7001` | `storefront/src/lib/data/onboarding.ts`, `product-onboarding-cta`, `onboarding-cta` | Read; only shown with a special cookie | Remove them |
| 14 | Minor (records) | The records contradict each other: `docs/decisions.md` says the domain is bought, `docs/build-checklist.md` says it isn't. CO-15, AD-22 and T41 in the trace still say "rest designed in ADR 0024", which is built by now | the files named | Read | One correction in each |
| 15 | Minor | **Some odd requests get "unknown error" (500) instead of a refusal:** the invisible null character in an address, a search or a text (54 places, our own routes too); a date filter that is no date, and a page number below zero (Medusa's lists); an unknown delivery option in Medusa's `calculate`. Nothing is given away, but robots could fill the error log and the alerts | All routes; best in `src/api/middlewares.ts` | Proven: `audit-odd-input.spec.ts`, 2 of 2 fail | One check before all routes that answers 400 |
| 16 | Minor | Prices of single pieces are written the American way: ₹3,499.00, and from one lakh on ₹124,999.00 instead of ₹1,24,999 (rule 12). Totals are right | `storefront/src/lib/util/money.ts:16` (`en-US`) | Seen | `en-IN`, paise only when there are any |
| 17 | Minor | "Customer Service" on the account page leads to "not found" | `storefront/src/modules/account/templates/account-layout.tsx:29` | Seen; the only broken link of 74 pages | `/contact` |
| 18 | Minor | The cart is wider than the screen: on a phone the price is cut off, at 1024 the page moves sideways. The list of quantities shows "1" twice | `storefront/src/modules/cart/` | Seen | With the design (Phase 13) |
| 19 | Minor | The page Coupons in admin refuses with technical words: 95% gives "offer.value_bp: Too big: expected number to be <=9000" | `admin/routes/coupons/page.tsx` | Seen | The name of the field and its limits in plain words |
| 20 | Minor (tests) | **GitHub leaves out the four browser tests of the payment test page** ("4 skipped, 18 passed"), because the page is switched off there, so nobody notices when that page breaks. In a shop without Razorpay keys two of them fail instead of being left out | `.github/workflows/ci.yml` (no `DEV_HARNESS`), `storefront/e2e/checkout-harness.spec.ts:71` | Seen in GitHub's log and in my copy | Switch the page on in that job; leave out only the two that need keys, with a clear note |
| 21 | Minor (tests) | On the owner's computer one test of the messages always fails: a closed connection answers only after 8 seconds there (Windows' "mirrored" network), the test waits 2.5 | `integration-tests/http/messages.spec.ts:178` | Proven: 20 of 21 twice there, 21 of 21 in a container and on GitHub | Wait longer |
| 22 | Minor, before the load test (14.2) | **Many buyers of one and the same piece in the same second wait in one queue, for 4 seconds at most.** On the owner's computer 13 to 15 of 20 cash orders got through; the others read "Many people are buying right now. Nothing was charged. Please try again." Nothing is sold twice. It matters when one piece becomes very popular, and the future server may be no faster | `checkout/stock.ts:24` (`STOCK_WAIT_S`), `checkout/start-payment.ts:124`; test `review-phase6.spec.ts:411` | Proven: that test failed 3 of 3 times there, also alone; green on GitHub | Measure it on the real server in 14.2; do less inside the lock, or let the page try again by itself |

## Corrections

The owner said on 26 Dec 2026: "Yes, fix them". Corrected the same day, on the branch `claude/second-audit-fixes`; ADR 0033.

| # | What was done | Guarded by |
|---|---|---|
| 1 | Not as proposed: the coupon stays free after 15 minutes, but a payment that comes later must claim it again. Used up: the money goes back (`coupon_used`). So nobody loses a coupon to a window that was left open | `audit-coupon-once.spec.ts` (7) |
| 2 | Every window keeps the end it had when it was replaced (`checkout_attempt.held_until`) | `audit-old-price.spec.ts` (5) |
| 3 | Login asks for a running hold | `audit-login-cart.spec.ts` |
| 4 | The last pieces: 45 minutes, then a pause of 15 for the same person | `holds.spec.ts` (4 new) |
| 5 | Neutral text with links; the final text in Task 13.2 | – |
| 6, 7 | The answer of the shop is shown, on the product page, in the cart and with addresses and delivery | – |
| 8 | The import writes the difference, inside the lock | `import.spec.ts` (1 new) |
| 9 | Both boxes say that they couldn't be loaded | – |
| 10 | 50 on a page, with a search | `admin-catalogue.spec.ts` |
| 11 | Base metal, closure, care notes and the disclosure line are checked, in the sheet and in admin | `catalogue.test.ts`, `test_validate_catalogue.py` |
| 12, 13 | Named or removed | `check_later.py` |
| 14 | Corrected. The domain: all later records say it isn't bought; the owner confirms it when it is due | `check_trace.py` |
| 15 | One check before all routes | `audit-odd-input.spec.ts`, `odd-input.test.ts` |
| 16, 17 | `en-IN`; link to `/contact` | – |
| 18 | The table and the total share the width; every number once | – |
| 19 | The form checks the same limits as the server and explains them | `coupon-form.test.ts` |
| 20 | The page is on in that job, with the dummy products. Only the two tests that need Razorpay's keys are left out, with a note | the tests themselves |
| 21 | Waits up to 20 seconds | `messages.spec.ts` |
| 22 | **Open:** measure it on the real server, `docs/later.md`, Task 14.2 | – |

## What was tried and held

- **An order without paying, or with another amount:** refused in every way that was read or tried; the order is made only after our server has asked Razorpay itself.
- **Charged twice, two orders for one payment, two refunds:** one cart gives one order; a second payment is recognised and its refund is asked for once. The database refuses more.
- **The same piece sold twice:** one lock, one trigger and one limit in the database, each enough alone.
- **Webhooks:** signature over the untouched message, saved once, done again without effect, asked again at Razorpay before anything counts.
- **Crashes at any step:** the job of every minute finishes what was begun. `late-payments.spec.ts` 14 of 14, `phase6-edges.spec.ts` 16 of 16, `webhooks.spec.ts` 25 of 25, `confirm.spec.ts` 18 of 18
- **Other people's data:** every shop route has an owner check; unknown and foreign ids look the same from outside. None of our own admin routes answers without a login.
- **Odd input:** 24,000 requests with odd values to all shop routes and our own admin routes: nothing opened, no technical details shown, no personal data in the log. 1 in 100 gets a general "unknown error" instead of a refusal (finding 15)
- **Text that attacks the database or a page:** values are always bound; the two places with raw HTML use a safe writer.
- **Emergency switches, limits, PAN (encrypted, never shown):** as the settings say.
- **Secrets:** none in the repository or its history.

## Phase gates

PASS · FAIL · NOT TESTABLE YET (with the reason)

### Phase 1

| Item | Result | Evidence |
|---|---|---|
| One command starts everything; admin opens | PASS | On the owner's computer: shop, admin, health pages and test inbox answer 200, the database and Redis are healthy (older branch, up for 18 hours). The finished (built) version of `main` starts too: admin opens, `/health/ready` answers `ok` |
| `pnpm check`, `pnpm test`, tests against real Postgres and Redis | PASS | Types and lint without errors · unit tests 758 + 194 + 72, `money.ts` 151 of 151 with 100% coverage · integration tests: table "Runs" |
| GitHub runs the checks; `main` is protected | PASS | Run 51862100943 of `7f7c64b`: all green, 18 browser tests included (4 left out, finding 20), 35 minutes. Rules read through GitHub: pull request and 3 checks required, no deletion, no force push |
| CLAUDE.md, PROGRESS.md, trace, PRD copies, ADRs | PASS | `check_trace.py`: 137 IDs and 42 tests; `check_later.py`: 20 notes |
| Medusa pinned; no secrets; secret scanning on | PASS | `pins:check`; only `.env.example` files in Git, my own search of the history found only fake keys; gitleaks runs on every push |
| Task 1.0, the owner's computer | NOT CONFIRMED | Everything runs there; only the owner's "yes" is missing |

### Phase 2A

| Item | Result | Evidence |
|---|---|---|
| Domain on Cloudflare, DNS, SSL | **FAIL** | Not connected (owner's choice: last step before launch) |
| Coming-soon site on the real domain; addresses sent to Razorpay, Cashfree, Meta | **FAIL** | The preview https://shivajewel.pages.dev works: all pages 200, unknown page 404, security headers, hidden from search engines, sample details |
| Email domain, SPF, DKIM, DMARC, mailboxes | **FAIL** | Needs the domain. Gmail password on hold |
| R2 storage with a key for each bucket, upload | PASS for the test bucket (the owner's proof) / **FAIL** for the keys of media, private and backups | Planned with the server |
| Robot check (Turnstile) with test keys | PASS | `login.spec.ts` |
| Tunnel for `/hooks/*` only; live keys refused | PASS / **FAIL:** fixed address `dev-api` needs the domain | Gate file read, `tunnel-lib.test.mjs`, `live-key-guard.test.ts` |
| Sentry, Telegram, uptime monitor | **FAIL** until seen once on the owner's computer; the monitor is done (owner) | Code tested |

### Phase 3

| Item | Result | Evidence |
|---|---|---|
| All product fields; real-metal fields empty | PASS | `jewellery.spec.ts` 7 of 7 |
| Categories and filter values, repeatable | PASS (3 of 3) | `seed-base.spec.ts` |
| Codes, addresses, 301 list (T26) | PASS | `admin-catalogue.spec.ts` 6 of 6 |
| CSV import | PASS (8 of 8) | `import.spec.ts` |
| Price history and prior price; price of ₹0 refused | PASS | `prices.spec.ts` 6 of 6; `audit-fixes.spec.ts` 8 of 8 |
| List, filters, sorts, stock, product page data | PASS (9 of 9, 1 of 1) | `listing.spec.ts`, `catalogue-speed.spec.ts` |
| Search (T01, T02), suggestions, searches without a result | PASS (7 of 7) | `search.spec.ts` |
| 20 real products, photos in R2 | NOT TESTABLE YET | Dummy products until Phase 13 (owner's decision) |

### Phase 4

| Item | Result | Evidence |
|---|---|---|
| Codes: hashed, 5 minutes, 5 tries, Indian numbers | PASS | `login.spec.ts` 47 of 47, `review-login.spec.ts` 7 of 7 |
| Limits, Turnstile, daily cap (T21, T37) | PASS | The same |
| Accounts, guest carts, addresses with pincode | PASS by email / NOT TESTABLE YET: WhatsApp (Phase 10) | `addresses.spec.ts` 12 of 12, `review-cart.spec.ts` 3 of 3. Finding 3 is about a cart during a payment |
| Ownership guard and sweep (T34) | PASS (12 of 12) | `ownership.spec.ts`, `order-access.spec.ts` 10 of 10 |
| Consent with history, preferences (AC-04) | PASS | `privacy.spec.ts` 32 of 32 |
| "Delete my data" (T25) | PASS / NOT TESTABLE YET: invoices (8.3) | `privacy.spec.ts`, `review-privacy.spec.ts` 7 of 7 |
| No personal data in logs (rule 10) | PASS | A made-up name sent in thousands of odd requests: 0 times in the log; `audit-fixes.spec.ts` |
| Independent review | PASS | 23 and 25 Dec 2026, and this one |

### Phase 5

| Item | Result | Evidence |
|---|---|---|
| Settings, admin page, history | PASS | `settings.spec.ts` 9 of 9 |
| GST | PASS / NOT TESTABLE YET: the accountant's answer (before 8.1) | `gst.spec.ts` 7 of 7 |
| Standard and same-day delivery | PASS / NOT TESTABLE YET: real pincodes (9.1, 14.1) | `delivery.spec.ts` 5 of 5 |
| COD rules and fee | PASS | `checkout-rules.spec.ts` 10 of 10, `cod.spec.ts` 15 of 15 |
| Online saving follows the way to pay | PASS | `totals.spec.ts` 10 of 10 |
| Coupons, T35, T08 | **FAIL** for T35 | Finding 1. Kinds, limits at one moment and messages: `offers.spec.ts` 16 of 16 (the coupon rush only when repeated, see "Runs") |
| One total, T33, T13 | PASS | `totals.spec.ts`, `discount-check.spec.ts` PASS, 2 of 2. Finding 2 keeps an old total alive, it doesn't change one |
| Gift wrap, free-delivery data | PASS | `totals.spec.ts` |

## Requirements that aren't "done + tested" yet

Counted by a script from `docs/requirements-trace.md`. None was forgotten: each waits for the later phase that its line names (nearly always the designed page in Phase 13).

| Phase | IDs |
|---|---|
| 1, 2A | No IDs of their own |
| 3 (21) | PL-01 to PL-07, SR-01 to SR-05, PD-04, PD-06, PD-07, PD-08, AD-02, T01, T02, T03, T26. (Done + tested: SR-06, AD-01) |
| 4 (15) | GL-06, HM-11, PD-09, CO-02, CO-03, CO-04, CO-09, AC-01, AC-04, AC-05, TR-01, T21, T25, T34, T37 |
| 5 (24) | PD-09, PD-16, CT-03, CT-04, CT-05, CT-06, CT-08, CO-05, CO-07, CO-08, CO-13, CO-15, CO-16, OF-03, AD-08, AD-13, AD-22, T05, T08, T13, T15, T33, **T35 (finding 1)**, T41. (Done + tested: OF-01, OF-02; finding 1 puts OF-01 in doubt) |

## Technical debt

| Phase | Risk | Item | In `docs/later.md`? |
|---|---|---|---|
| 5 | High | Findings 1 and 2 | **New.** To be added under "Phases 1 to 5, still open" |
| 5 | High | GST rates not confirmed by the accountant | Yes: part 2, before 8.1 |
| 5, 6 | High | Refunds are only asked for; somebody has to send them by hand at Razorpay | Yes: 7.2 |
| 4 | High | No working email account for the shop, so no real login code can be sent | Yes: part 2, before 10.1 |
| 4 | High | Only 10 sample pincodes; every other one is refused | Yes: part 2, before 14.1 |
| 6 | High | No real message of Razorpay has ever arrived at the shop, and UPI was never tried | Yes: 2B.2, 14.4 |
| 4 | Medium | WhatsApp login built but not proven | Yes: 10.1, 14.1 |
| 4, 5 | Medium | Every staff login can do everything; no limit for wrong staff passwords | Yes: 11.1 |
| 5 | Medium | Delivery days are our own estimate | Yes: 9.1 |
| 4 | Medium | After a restore from a backup, deletions must be repeated | Yes: 14.4 |
| 4, 5 | Medium | The corrections after both reviews were looked at only by their author (and by me now, the same kind of reviewer) | Yes: 12.1 |
| 1 to 5 | Low | Findings 3 to 22 | **New,** except the general remark on the starter's look (Phase 13) |
| 3 | Low | Medusa's own search index isn't used and writes warnings into the log | Yes: "No task yet". It should get a task |
| 1 | Low | 22 accepted weaknesses in build and test tools, look again before 21 Mar 2027 | Yes: 12.4 |
| 1 | Low | The checks on GitHub take 35 to 38 minutes and are stopped after 45 | Yes: 7.1 |
| 2A | Low | For the server: `MEDUSA_BACKEND_URL` must be set when the admin is **built**, and the database must be migrated from the same build that is started; otherwise the admin asks the wrong address and `/health/ready` says "fail" | **New,** to be added to 2B.2 |
| 1 | Low | 112 warnings of the lint check, no errors | Accepted |

## Runs

All on a separate copy of `7f7c64b`, with its own databases, Redis and inboxes. The owner's shop was only looked at, with two slips that did no harm: one made-up email went to its local test inbox, and my copy's admin first asked the owner's local backend a few questions without a login, which it refused.

| Check | Result |
|---|---|
| GitHub, run 51862100943 of the same commit | Green: types, lint, unit, 449 of 449 integration tests in 41 files, builds, 18 browser tests. 4 browser tests were left out there (finding 20) |
| `pins:check`, `format:check`, `audit:check`, `check_trace.py`, `check_later.py` | Green. 22 accepted weaknesses, none past its date |
| Types and lint | No errors, 112 warnings |
| Unit tests | Backend 758 of 758, shared 194, coming-soon 72, scripts 24, Python 55. `money.ts` 100% covered. In two full runs on the busy computer, 6 and then 2 backend tests went over their limit of 5 seconds; each passed when repeated. One needs over 4 seconds even alone, so that limit is tight |
| Integration tests, 41 files | 39 files completely green; `messages` 20 of 21 and `review-phase6` 19 of 20 (see below). In `late-payments` only the address of the test inbox had to be changed, because my copy has its own |
| Failed at first, only by a time limit | `ownership`, `seed-base`, `razorpay`: green when repeated. `messages`: finding 21. `offers` (coupon rush): green when repeated |
| Failed every time on the owner's computer, green on GitHub | 1 of 21 in `messages` (finding 21), 1 of 20 in `review-phase6` (finding 22) |
| Builds | Backend, admin and shop build without errors. The shop refuses to build a live version with the test page in it |
| Browser tests, phone and computer | 20 of 22. The other two need Razorpay's test keys, which this copy didn't have |
| By hand | Login by code, search, cart, coupon, address, cash order, emails, cancelling; all seven admin pages of our own, the product details, the switch for COD |
| New tests of this audit | `audit-coupon-once` 2, `audit-old-price` 2, `audit-login-cart` 2, `audit-odd-input` 2: all eight **fail on purpose**, because they show the faults. They must be green after the corrections |

## Not looked at

Real money and live keys · Razorpay's real window (done on 26 Dec 2026 in the other chat, `docs/reviews/phase-6-gate.md`) · Cloudflare's robot check with its real key, the R2 storage, Sentry and Telegram (no keys in my copy, and I didn't open yours) · the real domain · how it looks (Phase 13) · load (Phase 14).
