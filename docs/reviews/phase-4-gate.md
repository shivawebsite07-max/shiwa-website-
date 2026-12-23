# Phase 4 gate and independent review

# Second run (23 Dec 2026, commit `bfeed66`)

**Verdict: GATE PASSED.** All 16 findings of the first run are fixed. Audit only: no code changed in this run.

| Item | Result | Evidence |
|---|---|---|
| Codes: hashed, 5 minutes, 5 tries, Indian numbers only | PASS | Walk: only hashes in the database, valid 00:05:00, right code refused after 5 wrong ones, 3 non-Indian numbers refused. `login.spec.ts` |
| Limits per number, address and day; Turnstile; daily cap with alert (T21, T37) | PASS | Walk: 200, 200, 200, 429; no Turnstile token → 400. `login.spec.ts` "T21", "T37"; `review-login.spec.ts` L3, L6, L7 |
| Phone as login ID; guest cart; guest becomes customer; addresses with pincode | PASS / NOT TESTABLE YET: real WhatsApp (Phase 10) | Walk: guest cart moved to the account; unknown pincode refused; wrong state corrected to Delhi. Phone login passes against the test inbox. L1, L2, L4 |
| Ownership guard on every route, with a sweep test (T34) | PASS | `ownership.spec.ts`, now also with `fields=`; C1–C3; browser tests `cart-links`, `account` |
| Consent records with history; preferences API (AC-04) | PASS | Walk: a guest's tick records nothing, the emailed yes "given", the emailed no "withdrawn". `privacy.spec.ts`; P2, P3 |
| "Delete my data" (T25) | PASS / NOT TESTABLE YET: keeping invoices (Phase 8) | Walk: account with two emails deleted, 0 of 177 tables hold either one, confirmation sent. `privacy.spec.ts` "T25"; P1, P4–P7 |
| Independent review run | DONE for the first run | Its 17 tests pass now. The fixes themselves were checked by their author only, see debt |

Checks: integration 200 + 3 passed (43 + 28 + 33 + 47 + 32 + 17); unit 394 / 186 / 72, `money.ts` 100%; browser 22 of 22 (phone and
desktop size); repo scripts 21; `pnpm check`, format, pins, audit (0 blocking, 22 accepted) and trace OK; both apps build;
migrations tried forward, back and forward.

**What fixed each finding:** 1 `cart/resume` and the UCP pages removed, `payment-return` takes only the visitor's own cart · 2 `no-store` ·
3 `erasePayments` · 4 `unlinkedAccount` · 5 code to the present contact, notice, other devices logged out · 6 emailed link and
`/offers` · 7 `ordersOf` (email **and** phone proven) · 8, 11 `former_contact` · 9 limits per purpose, reserved daily part · 10 `networkOf`
· 12 `openSession` in one statement · 13 `message_log.order_id` · 14 `mailboxOf` · 15 `signout` · 16 tests above. ADRs 0002, 0014, 0017.

**Not yet "done + tested":** GL-06, HM-11, PD-09, CO-02, CO-03, CO-04, CO-09, AC-01, AC-04, AC-05, TR-01, T21, T25, T34, T37. Their Phase 4
part is done; they wait for screens (13), WhatsApp (10), invoices (8), delivery and COD (5, 9) and the launch run (14).

**Debt:** the table at the end still holds, except the flaky alert test, which did not fail again. New:

| Risk | Item | Planned |
|---|---|---|
| Medium | The fixes changed login and deletion code and had no second, independent review | Offered to the owner; at the latest Phase 12 |
| Medium | Someone who lost their only email or phone can't change it alone; staff need a checked way | Phase 11 |
| Low | A guest order that is never closed keeps the parcel's address after an account deletion | Phase 7 |
| Low | Anybody can still block one person's **login** codes for 10 minutes; T21 asks for exactly this limit | Accepted |
| Low | `updatePaymentSessions` is missing in Medusa's types; check at every Medusa update | Each update |

---

# First run (23 Dec 2026, commit `0014c3f`)

**Verdict: GATE FAILED.** One critical and seven major problems must be fixed first. Audit only: no shop code changed.

## Milestone

"Walk" = the real server on a new, empty database, driven by a script. "Spec" = `apps/backend/integration-tests/http`.

| Item | Result | Evidence |
|---|---|---|
| Codes: hashed, 5 minutes, 5 tries, Indian numbers only | PASS | Walk: only hashes in the database, valid 00:05:00, right code refused after 5 wrong ones, 3 non-Indian numbers refused. `login.spec.ts` (T21, T37 and "checking a code") |
| Limits per number, address and day; Turnstile; daily cap with alert (T21, T37) | PASS | Walk: 200, 200, 200, 429; no Turnstile token → 400. Spec with a fake Turnstile: 50 requests, 20 sent, 30 blocked, 1 alert. The cap counts messages (email 300, WhatsApp 500), not rupees |
| Phone as login ID; guest cart; guest becomes customer; addresses with pincode | PASS (email) / NOT TESTABLE YET (real WhatsApp, Phase 10) | Walk: guest cart moved to the account; unknown pincode refused; wrong state corrected to Delhi. WhatsApp login passes against the test inbox. Findings 4 and 5 are in this area |
| Ownership guard on every route, with a sweep test (T34) | PASS | Walk: another customer's address gives the same 404 as an unknown id. `ownership.spec.ts`. Finding 1 goes round it through the storefront |
| Consent records with history; preferences API (AC-04) | **FAIL** | History works and can't be changed, but consent given as a guest can't be withdrawn, and a stranger can give it (finding 6) |
| "Delete my data" (T25) | **FAIL**; keeping invoices NOT TESTABLE YET (Phase 8) | Simple case passes: 0 of 176 tables still hold the email. Payment records and an earlier email are missed (findings 3, 8) |
| Independent review run | DONE | Below. Fresh reviewer who had not seen the code being written |

Checks: integration 173 passed (43 + 28 + 33 + 43 + 26); unit 378 / 186 / 72; repo scripts 21; `pnpm check`, format, pins, audit
and trace OK; CI run 51186776440 green on this commit. In one of four backend unit runs `telegram.test.ts` ("forgets expired
incidents") passed its 5-second limit while the machine was overloaded; the next three runs passed.

## Findings

All 17 tests in `review-cart`, `review-login` and `review-privacy.spec.ts` fail today, in the reviewer's run and in a second
run. **They stay red, and so does CI, until the problems are fixed.** C1–C3 partly read the storefront's source text:
replace them with browser tests when fixing.

| # | Severity | Problem | Where | Test |
|---|---|---|---|---|
| 1 | Critical | A link can put a stranger's cart in a visitor's browser. The stranger, who knows the cart id, reads the name, phone, address and email typed at checkout, and for 30 minutes the order. Guests only | storefront `cart/resume/[cartId]/route.ts`, `api/payment-return/route.ts` | C1, C2 |
| 2 | Major | The storefront caches customer and cart data; it is still shown after the login ended elsewhere, and stays on disk after deletion | storefront `lib/data/customer.ts:39`, `cart.ts:54`, `:406`, `fulfillment.ts:24` | C3 |
| 3 | Major | Deletion misses `payment_session` and `account_holder` | `src/privacy/erase.ts` | P1 |
| 4 | Major | If the server stops during a first login, that email can never log in | `src/workflows/customers/create-login-customer.ts`, `src/auth/account.ts` | L1 |
| 5 | Major | Someone with an open login (lost phone) can replace the email and delete the account; the owner gets no message | `src/auth/account.ts:60` | L2 |
| 6 | Major | Anyone can record marketing consent for another person's email; guest consent can't be withdrawn | `src/api/store/carts/[id]/consent/route.ts` | P2, P3 |
| 7 | Major | A guest order typed with my email counts as mine: my data copy shows that person's details, and their open order blocks my deletion | `src/privacy/person.ts:29` | P4, P5 |
| 8 | Major | Deletion misses guest orders made with an earlier email of the account | `src/privacy/person.ts:29` | P6 |
| 9 | Minor | A stranger can use up somebody's codes (10 minutes, or the day), and with patience the shop's daily allowance | `src/modules/logins/service.ts:63` | L6 |
| 10 | Minor | The order-tracking limit doesn't hold for IPv6 | `src/api/_middlewares.ts:196` | L3 |
| 11 | Minor | A stop while an email is replaced leaves the old one as a login | `src/auth/account.ts:83` | L4 |
| 12 | Minor | A login at the same moment as the deletion stays open | `src/auth/session.ts` | L5 |
| 13 | Minor | Deleting my account also clears the message log of people I sent presents to | `src/privacy/erase.ts:114` | P7 |
| 14 | Minor | Gmail "+word" addresses each get their own code limit | `src/auth/codes.ts` | L7 |
| 15 | Minor | The 30-minute order pass stays in the browser after logout (by reading only) | storefront login data | none |
| 16 | Minor | Test gaps: `fields=` in the sweep, real payment route in T25, storefront cart links | specs | none |

Held up: the guard against changed paths, methods and repeated keys; codes under parallel use; staff and customer logins kept
apart; the signed order pass; bound SQL values; encrypted queued codes; consent rows protected by the database.
Not checked: real Turnstile, Cloudflare, WhatsApp and Gmail; real process kills (crash states were simulated).

**To pass:** fix 1–8 and rerun the gate. 9–16: fix, or the owner accepts them in writing.
Owner's decision inside 7: only count a guest order as mine once it is proven (recommended), which changes ADR 0017 point 4.

## Phase 4 requirements not yet "done + tested"

GL-06, HM-11, PD-09, CO-02, CO-03, CO-04, CO-09, AC-01, AC-04, AC-05, TR-01, and T21, T25, T34, T37. All wait for later
phases (screens 13, WhatsApp 10, invoices 8, delivery and COD 5/9). AC-04, AC-05 and T25 also wait for the fixes above.

## Debt

| Risk | Item | Planned |
|---|---|---|
| High | No working shop email account, so no real code can be sent | Owner, before launch |
| High | Only 10 sample pincodes loaded | Owner, before launch |
| High | A cart can be completed without an address | Phase 6 |
| Medium | Real WhatsApp sending and delivery reports | Phase 10 |
| Medium | Open-order check doesn't know refunds and returns | Phases 7, 8 |
| Medium | Backups keep deleted people until they expire; deletions must be repeated after a restore | Phase 14 |
| Medium | GST state codes and the pincode file's licence not confirmed | CA, Q13 |
| Medium | Medusa's workflow log keeps addresses up to 3 days | Accepted, ADR 0017 |
| Low | Addresses typed by staff are not checked | Phase 11 |
| Low | Anonymous cookie choices have no end date | Phase 13 |
| Low | One alert test can time out on an overloaded machine | Next test work |
