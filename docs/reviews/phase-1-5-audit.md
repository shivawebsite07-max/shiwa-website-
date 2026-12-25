# Phases 1 to 5: gate (C.4) and independent review (C.5)

25 Dec 2026, `main` at commit `41f6ba7`. **Audit only: no shop code was changed.** New are this report, the test file `review-phase1-5.spec.ts` with its helper, and
lines in `docs/later.md` and `PROGRESS.md`. The shop isn't live, so nobody has lost money.

**Corrected the same day, on the owner's word: findings 4, 5, 7, 10, 11 and 12** (table "Corrections" below). The verdicts and findings are left as they were found.

"Phase 6 code" means the branch `claude/amazing-cerf-0k31ka` of the other chat (tried at commit `04da810`). It isn't merged into `main` yet.

## Verdicts

| Phase | Verdict | What must be fixed |
|---|---|---|
| 1 · Foundation | **GATE PASSED** | Nothing |
| 2A · Cloudflare, email, tunnel | **GATE FAILED** (as before, the owner's choice) | The six owner steps in the table of Phase 2A. All code of this phase is done |
| 3 · Catalogue | **GATE FAILED** on one new point | Finding 4: a price of ₹0, ₹0.01 or below zero is accepted in admin |
| 4 · Customers and privacy | **GATE FAILED** on one new point | Finding 5: names, email addresses and streets in the log |
| 5 · Prices, coupons, delivery | **GATE FAILED** on `main` | Findings 1 to 3. All three are corrected in the Phase 6 code; the phase passes when that is merged and the three tests are green |

## Findings of the review

"Tried" means done on the running shop (or in a test) and repeated. Paths are below `apps/backend/src`.

| # | Severity | What happens | Where | How it was shown | Fix | Phase 6 code |
|---|---|---|---|---|---|---|
| 1 | **Blocker** (T33) | **Far too little to pay.** A cart with a 10% coupon goes from 10 pieces to 1. For a moment one piece has the discount of ten: a necklace of ₹3,499 costs ₹79 instead of ₹3,099.10, and the shop says it can be paid. Only normal calls of a browser are needed. No money can be lost on `main`, because no payment can start there yet | `checkout/totals.ts` `bringUpToDate` asks only *whether* there is a discount, not whether it is right; `offers/facts.ts` `cartLines` | Tried: 130 of 300 looks were wrong. The start of a payment let the wrong total pass all its checks twice. Test "BLOCKER 1a" | Work out the discount ourselves and give no total until it fits | **Corrected**, the test passes there |
| 2 | **Blocker** (T35) | Coupon A is swapped for B: for a moment the shop names B but takes off A's discount. A coupon "once per customer" can be used again and again | `offers/cart-coupon.ts` `chooseCoupon`; `versionOf` in `checkout/totals.ts` lacks the coupon | Tried: 98 of 168 looks. Test "BLOCKER 1b" | As 1; the coupon becomes part of `version` | **Corrected**, the test passes there |
| 3 | **Critical** (T35) | A payment has started with a coupon that works once. The coupon is taken off in another tab, a second cart uses it, and a second payment starts | `offers/cart-coupon.ts` `removeCoupon`; `IS_USE` in `offers/facts.ts` | Tried. Test "CRITICAL 2" | A coupon counts as used by every payment that can still arrive | **Corrected**, its own test "CRITICAL 2" passes (run again for this audit; mine can't run there, because payments start on another route) |
| 4 | **Major, new** | Staff can save a price of ₹0, ₹0.01 or −₹5 without any warning, for a product and in a sale. At ₹0 the piece costs only the delivery, or nothing next to other pieces. Below zero nobody can put it in a cart. The CSV import refuses 0, the admin pages don't | `catalogue/mrp-check.ts`, `workflows/hooks/catalogue-rules.ts`, `api/_middlewares.ts` `checkPriceListPrices` (its pattern allows 0) | Tried twice | Refuse everything below ₹1 in the same three places; report it in the nightly check | **Still open. There, a real cash order for a ₹0 piece was accepted** |
| 5 | **Major, new** (rule 10) | When the database refuses something, Medusa's own error handler writes the whole statement with its values into the log: email, name, house number, street. A visitor can cause this with one odd character. Sentry would get name and street too; phone, email and pincode are masked there | `api/middlewares.ts` `reportingErrorHandler` → Medusa's `errorHandler`; `lib/sentry.ts` | Tried: the email address is in the log; `scrubText` keeps name and street | Give both only the kind of the error (`errorNote()` of the Phase 6 code) | **Still open.** Its MAJOR 7 corrected our own log lines, not this way |
| 6 | Major | Medusa's route `POST /admin/workflows-executions/:id/run` is open to every staff login and can cancel an order past our own rules | `api/middlewares.ts` | Tried (401 without a staff login) | Close it | **Corrected** |
| 7 | Minor (before 11.1) | Anybody can register an email address as a staff login. It gives **no** access. But if it is the address of a future member of staff, their invitation fails: "Identity with email already exists" | Medusa's `POST /auth/user/emailpass/register` | Tried twice | Close it except with a valid invitation | **Still open** |
| 8 | Minor (planned) | Staff login has no limit for wrong passwords: 150 in 5 seconds | Medusa's `/auth/user/emailpass` | Tried | Prompt Book 11.1, and Cloudflare Access in 2B.3 | Open, as planned |
| 9 | Minor | A quantity of 0.01 is saved as 0; the visitor's own cart then answers with an error. Nobody pays less with it | Medusa's route for cart lines, `checkout/totals.ts` | Tried | Only whole numbers | **Corrected** |
| 10 | Minor | Changing `COOKIE_SECRET` silently forgets blocked phone numbers, counted refusals and coupon limits per phone. `docs/secret-keys.md` says that it only logs people out | `auth/keyed-hash.ts` | Read | Say it in `docs/secret-keys.md`, or use a key of its own | **Still open** |
| 11 | Minor | A PAN with an impossible fourth letter is accepted (ABC**X**E1234F) | `checkout/tax-identity.ts:24` | Tried | Allow only the letters that exist | **Still open** |
| 12 | Minor | The check for weak secrets looks at `NODE_ENV`, the other start checks at `APP_ENV`. A server started with only `APP_ENV=production` could run with the example secrets | `lib/env.ts:30` | Read | Look at both | **Still open** |
| 13 | Minor (before launch) | If Cloudflare's site key is missing in a build of the shop, the login page crashes and the build doesn't warn | storefront `check-env-variables.js` | Read | Refuse the build | **Corrected** |
| 14 | Minor | "jumka" and "झुमका" find nothing. No code needed: add them in admin → Search words | `search_synonym` data | Tried | Owner or 13.2 | – |

**Weak spot of the tests:** all test runs share one Redis queue, so two runs at the same time take each other's messages and fail in odd places. It happened three times here; alone every test passes. GitHub isn't affected. Never start two runs at once.
None of the older tests changed quantity or coupon at the moment of a total, set a price of 0, or read the log after an error of the database.

## Corrections (25 Dec 2026, after the audit)

`audit-fixes.spec.ts`: 6 of its 8 tests fail on the code of the audit and all 8 pass now (the other two show that normal prices and invitations still work).

| # | What is different now | Tests |
|---|---|---|
| 4 | A price below ₹1 is refused on every way in: new product, new or changed variant, several at once, new or changed sale, sale opened again. The nightly check alerts the owner if one got in past that | `audit-fixes.spec.ts`: "finding 4" |
| 5 | Every line that Medusa or we write to the log goes through a filter (`lib/safe-logger.ts`). An error of the database is named by its code and table only. Sentry gets no statement of the database either (`lib/scrub.ts`). ADR 0006 | `audit-fixes.spec.ts`: "finding 5"; `safe-logger.test.ts`, `error-note.test.ts`, `scrub.test.ts` |
| 7 | Only an address with an open invitation can register as staff (`auth/staff-invite.ts`) | `audit-fixes.spec.ts`: "finding 7"; `login.spec.ts` |
| 10 | `docs/secret-keys.md` says what is forgotten, and never to change the key | – |
| 11 | The fourth letter of a PAN must be a kind of holder: A B C E F G H J L P T | `tax-identity.test.ts` |
| 12 | Weak secrets are also refused when only `APP_ENV` says staging or production | `env.test.ts` |

Findings 1, 2, 3, 6, 9 and 13 are corrected by Phase 6, in `main` since 26 Dec 2026. `review-phase1-5.spec.ts` starts its payments on the new route (`/store/carts/:id/pay`) and passes 3 of 3.

**So Phases 3, 4 and 5 have no open finding of this audit.** Phase 2A still waits for the owner's steps; finding 8 stays planned for 11.1, and 14 needs no code.

## What was tried and held

- **Paying less:** price, discount, total, fee or another currency sent by the browser is refused and noted. Fractions of a piece don't help.
- **An order without paying:** refused in every way tried; 0 orders in the database at the end.
- **Same unit sold twice, coupon used twice at once:** 6 customers at the same moment for the last use: exactly one got it. Stock that falls while the cart is open: refused by name.
- **Webhooks:** wrong signature, changed body, 2 MB, no event id, unknown event; the same event 20 times at once: saved once.
- **Other people's data:** 16 routes for a cart or address of another customer, also with odd spellings: always "not found". A customer login on admin routes: refused, and the other way round.
- **Login codes:** the same code 5 times at once gives one login; 12 wrong guesses at once lock it; 10 requests at once send 3; a made-up visitor address doesn't help.
- **"Delete my data" (T25):** after the deletion the customer was in none of the 188 tables. The export has only their own data.
- **Amounts:** online saving, COD fee and limit, delivery fee, every coupon kind and GST (Delhi and elsewhere) agree with a calculation by hand.
- **Emergency switches:** checkout, cash and online payment stop at once on the server.
- **Text that attacks the database or a page,** in search, coupon, address and tracking: harmless. A PAN is encrypted and in no log.
- **Tunnel gate:** 19 addresses, only `/hooks/<name>` passes; 1.5 MB is refused.

## Phase gates

PASS · FAIL · NOT TESTABLE YET (with the reason)

### Phase 1

| Item | Result | Evidence |
|---|---|---|
| One command starts everything; admin opens | PASS | `pnpm dev:up` in a fresh copy: database, Redis, backend and test inbox up, migrations and seed done; shop, admin and inbox answer 200. In the first try the shop page stopped, because files here belong to "root"; not so on a normal computer |
| `pnpm check`, `pnpm test`, tests against real Postgres and Redis | PASS | Twice: unit 700 + 186 + 72, `money.ts` 100%; database 3; 26 files of integration tests (numbers below) |
| GitHub runs the checks; `main` is protected | PASS | Run of `41f6ba7` green; rules read through GitHub: pull request and 3 checks required, no deletion, no force push |
| CLAUDE.md, PROGRESS.md, trace, PRD copies, ADRs | PASS | `check_trace.py`: 137 IDs and 42 tests; `check_later.py` |
| Medusa pinned; no secrets; secret scanning on | PASS | `pins:check`; no `.env` in the history; scanning and push protection are on |

### Phase 2A

| Item | Result | Evidence |
|---|---|---|
| Domain on Cloudflare, DNS, SSL | FAIL | No domain yet (owner: last step before launch) |
| Coming-soon site on the real domain; addresses sent to Razorpay, Cashfree, Meta | FAIL | Builds; the live build refuses because `siteUrl` is the last dummy value, which is right |
| Email domain, SPF, DKIM, DMARC, mailboxes | FAIL | Needs the domain. Gmail password on hold |
| R2 buckets, keys, upload | PASS for the test bucket (the owner's proof) / FAIL for the keys of the other buckets | Not reachable from here |
| Turnstile and test keys | PASS | With Cloudflare's real service and its test keys: login in the browser works; with the key that always says no, the shop sends no code |
| Tunnel for `/hooks/*` only; live keys refused | PASS / FAIL: fixed address `dev-api` needs the domain | Gate tried with 19 addresses; `live-key-guard.test.ts` |
| Sentry, Telegram, uptime monitor | FAIL until proven once on the owner's computer; the monitor is done (owner) | Code tested |

### Phase 3

| Item | Result | Evidence |
|---|---|---|
| All product fields; real-metal fields empty | PASS | `jewellery.spec.ts`, admin opened |
| Categories and filter values, repeatable | PASS | Seed run on an empty database; `seed-base.spec.ts` |
| Codes, addresses, 301 list (T26) | PASS | One step, no circles, no foreign target; renamed twice |
| CSV import | PASS | 20 of 20 created by the real importer; `import.spec.ts` |
| Price history and prior price | PASS | `prices.spec.ts`; also tried with a sale. **Finding 4 is about the price itself** |
| List, filters, sorts, stock, product page data | PASS | Every filter's count equals its list; no piece twice while paging |
| Search (T01, T02), suggestions, searches without a result | PASS | Tried; finding 14 |
| 20 real products, photos in R2 | NOT TESTABLE YET | Dummy products until Phase 13 (owner's decision) |

### Phase 4

| Item | Result | Evidence |
|---|---|---|
| Codes: hashed, 5 minutes, 5 tries, Indian numbers | PASS | Tried; `login.spec.ts` |
| Limits, Turnstile, daily cap (T21, T37) | PASS | Tried, also with many at once |
| Accounts, guest carts, addresses with pincode | PASS by email / NOT TESTABLE YET: WhatsApp (Phase 10) | Whole way in a browser, phone and desktop |
| Ownership guard and sweep (T34) | PASS | Tried on 16 routes; `ownership.spec.ts` |
| Consent with history, preferences (AC-04) | PASS | Tried |
| "Delete my data" (T25) | PASS / NOT TESTABLE YET: invoices (8.3) | Tried |
| Independent review | PASS | 23 Dec 2026, and this one |
| No personal data in logs (rule 10) | **FAIL** | Finding 5 |

### Phase 5

| Item | Result | Evidence |
|---|---|---|
| Settings, admin page, history | PASS | Page opened; an outdated save and wrong values are refused |
| GST | PASS / NOT TESTABLE YET: the CA's answer (before 8.1) | By hand; `gst.spec.ts` |
| Standard and same-day delivery | PASS / NOT TESTABLE YET: real pincodes (9.1, 14.1) | Tried |
| COD rules and fee | PASS / NOT TESTABLE YET: a real cash order (Phase 6) | Tried |
| Online saving follows the way to pay | PASS | Tried |
| Coupons, T35, T08 | **FAIL** for T35 | Findings 2 and 3; kinds, limits and messages pass |
| One total, T33, T13 | **FAIL** for T33 | Finding 1; T13 passes |
| Gift wrap, free-delivery data | PASS | Tried; not offered without a price |

## Requirements that aren't "done + tested" yet

None of them was forgotten: each waits for the later phase that its line in `docs/requirements-trace.md` names (nearly always the designed page in Phase 13).

| Phase | IDs |
|---|---|
| 1, 2A | No IDs |
| 3 (21) | PL-01 to PL-07, SR-01 to SR-05, PD-04, PD-06, PD-07, PD-08, AD-02, T01, T02, T03, T26 |
| 4 (15) | GL-06, HM-11, PD-09, CO-02, CO-03, CO-04, CO-09, AC-01, AC-04, AC-05, TR-01, T21, T25, T34, T37 |
| 5 (24) | PD-09, PD-16, CT-03, CT-04, CT-05, CT-06, CT-08, CO-05, CO-07, CO-08, CO-13, CO-15, CO-16, OF-03, AD-08, AD-13, AD-22, T05, T08, T13, T15, **T33**, **T35**, T41 |

## Technical debt

In `docs/later.md`? "New" = added today.

| Phase | Risk | Item | Listed under |
|---|---|---|---|
| 3, 5 | High | Findings 1 to 5 | New: "Phases 1 to 5, still open" |
| 4 | High | No working email account for the shop, so no real code can be sent | Part 2, before 10.1 |
| 4 | High | Only 10 pincodes; every other one is refused | Part 2, before 14.1 |
| 5 | High | GST rates not confirmed by the CA | Part 2, before 8.1 |
| 4 | Medium | WhatsApp login built but not proven | 10.1, 14.1 |
| 4, 5 | Medium | Every staff login can do everything | 11.1 |
| 4 | Medium | Staff login: no limit for wrong passwords; strangers can register an address | New: 11.1 |
| 4 | Medium | After a restore, deletions must be repeated | 14.4 |
| 3, 5 | Low | Findings 10, 11 and 12 | New: "Phases 1 to 5, still open" |
| 1 | Low | 22 accepted weaknesses in build and test tools; look again before 21 Mar 2027 | 12.4 |
| 1 | Low | 88 warnings of the lint check, no errors | Accepted |
| 4 | Low | Medusa's workflow log keeps addresses up to 3 days | Accepted, ADR 0017 |

Nothing that `docs/later.md` lists for Phases 1, 3, 4 or 5 is still open. For Phase 2A both of its lines are.

## Runs

| Check | First | Second |
|---|---|---|
| Unit | 700 + 186 + 72 passed | the same |
| Integration, 26 files | 294 of 295; the one failure came from my own second run at the same time, alone it passes | 295 of 295, in three separate copies with a queue each |
| Browser tests (phone, desktop) | 18 of 18 | 18 of 18; a third time with Cloudflare's real robot check: 18 of 18 |
| Types, lint, format, pins, audit, trace, scripts | OK | OK |
| Builds | storefront, coming-soon | backend |
| GitHub, commit `fe95d8c` | 295 of 295 older tests pass, the 3 new ones fail. Builds and browser tests come after them there and didn't run | – |
| `review-phase1-5.spec.ts` | 3 of 3 **fail**, as they should on `main` | the same |

## Not looked at

The live keys of Cloudflare's robot check, Razorpay, R2, Sentry and Telegram (not reachable or no keys here) · the real domain and `pages.dev` · every form on the admin pages (each page was opened; their routes were tried) · how it looks (Phase 13) · load (Phase 14).
