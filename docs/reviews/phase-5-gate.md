# Phase 5 gate: cart, pricing, GST, promotions, shipping and COD

# Second run (23 Dec 2026, commit `d508f46`)

**Verdict: GATE PASSED.** The one failed point of the first run (1b) is fixed. Audit only: no code changed in this run.

"Walk" = the real server on a new, empty database, driven by a script: 34 of 34 checks pass (27 as in the first run, 7 new).
Cloudflare's robot check was imitated, because this machine can't reach it.

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Every configurable value of `docs/decisions.md`, admin page, audit trail | PASS | `decisions.test.ts` compares all lines of Part 3 with the settings. Three have a written reason instead: PAN (law), soft-launch coupon (made on the Coupons page), plating promise (none yet). Walk: code 3 minutes in the database, on the page and in the email; the right code refused after 3 wrong tries; login 7 days in token and database; guest's order 10 minutes; 100 tries refused; change in the history with the person. Browser: saved on the admin page, shop page says "4 minutes", login cookie ends in 12.00 days. Apology coupon: four calls at once for one payment give one code; ₹150 after a change; none at ₹0; a second one refused by the database |
| 2 | GST | PASS / NOT TESTABLE YET: "CA confirmed" (before Phase 8, decision 0-e) | Walk, as in the first run |
| 3 | Shipping options | PASS / NOT TESTABLE YET: the real pincode list | Walk |
| 4 | COD rules and fee | PASS / NOT TESTABLE YET: a real cash order (Phase 6) | Walk |
| 5 | Online saving | PASS | Walk: ₹428 online, ₹527 cash |
| 6 | Coupons, T35, T08 | PASS | Walk: 200, 409 × 5; four clear messages |
| 7 | One total, T33, T13 | PASS / NOT TESTABLE YET: the Razorpay amount (6.5) | Walk: three made-up prices refused, 3 log lines |
| 8 | Gift wrap, free-delivery data | PASS | Walk |

**Checks:** integration 24 files, 259 passed (59 + 116 + 84); unit 660 / 186 / 72; database 3; `money.ts` 100%; browser 22 of 22; repo
scripts 21; types (also on a clean copy, like GitHub), lint (0 errors), format, pins, audit (0 blocking, 22 accepted), trace OK;
backend builds; migration forward, back, forward. GitHub was green on the commit before (`885621d`, all three jobs).

**Requirements not yet "done + tested":** the same 24 as in the first run, each waiting for a later phase.

**Debt:** the table of the first run still holds. New:

| Risk | Item | Planned |
|---|---|---|
| Medium | The apology coupon is made but nobody receives it until late payments are recognised | Task 6.6 |
| Low | Meta's WhatsApp template names 5 minutes as fixed text | Phase 10; admin says so |
| Low | On the page Login codes the last person to save wins (Shop settings warns if somebody else saved in between) | Phase 11 |
| Low | More tries set in admin also count for codes that are already out, for the few minutes they live | Accepted |

---

# First run (23 Dec 2026, commit `4e8409a`)

Audit only: no shop code changed in this run.

**Verdict: GATE FAILED,** on one point: five values that `docs/decisions.md` Part 3 lists as changeable in admin are not in the
settings. Everything that decides a rupee passes.

"Walk" = the real server on a new, empty database (13 s of migrations, base seed, 20 dummy products), driven by a script over
the shop's and admin's own routes: 27 of 27 checks pass. In the first run 2 failed because of mistakes in the script (a wrong column
name; it expected status 409 where the shop answers 400 "Somebody else changed these settings"); the shop was not changed. Specs are in `apps/backend/integration-tests/http`.

## Milestone

| # | Item | Result | Evidence |
|---|---|---|---|
| 1a | Settings with an admin page and an audit trail | PASS | Walk: change saved with who, when, old ₹5,000 and new ₹4,000; second person saving at once refused; changing or deleting the trail refused by the database; 401 without login. Page with 10 groups and "Last changes" opened in a browser. `settings.spec.ts` |
| 1b | **Every** configurable value of `docs/decisions.md` | **FAIL** | Missing: code validity (5 minutes) and attempts (5), days logged in (30), order details after a tracking code (30 minutes): fixed in the code. Apology coupon (₹100): not built, planned for Phase 6 in ADR 0018. Not counted: the PAN amount (fixed by law), the soft-launch coupon (no amount decided; can be made on the Coupons page) and the plating promise (none until decision 22) |
| 2a | GST 3% inclusive, rate per product, CGST + SGST in Delhi, IGST elsewhere, rates for extras can be changed | PASS | Walk: ₹3,499 has ₹101.91 GST: Delhi 50.96 + 50.95, Mumbai 101.91 IGST, same price. Delivery and COD fee at 18%: GST rises, price stays. `gst.spec.ts` "T15", `gst.test.ts` |
| 2b | "CA confirmed" | NOT TESTABLE YET | Waits for the CA (Q4, Q13). Moved by the owner to before Phase 8 (decision 0-e) |
| 3 | Standard delivery free above the threshold, else ₹79; same-day in NCR before 1 pm | PASS / NOT TESTABLE YET: the real pincode list | Walk: ₹79 at ₹399, free at ₹3,499; listed pincode: same day before the cut-off, next day after it; not in Mumbai. Built so that after 1 pm it becomes next-day delivery instead of disappearing (decision 15). The list is empty, so it isn't offered now. `delivery.spec.ts` |
| 4 | COD rules: highest amount, blocked pincodes and numbers, refusals, never at ₹2 lakh, fee | PASS / NOT TESTABLE YET: a real cash order (Phase 6) | Walk: above ₹5,000 refused with the reason; a limit of ₹2 lakh can't be saved; blocked pincode, blocked number, COD switch. `checkout-rules.spec.ts` "stops after two refused parcels"; `rules.test.ts` |
| 5 | Online saving only for online payment, total follows the choice | PASS | Walk, same cart: online ₹428, cash ₹527, nothing chosen ₹478 |
| 6 | Coupons: every type of OF-01, limits, T35, T08 | PASS | Walk: % off, ₹ off, free delivery, buy 2 get 1, first order, online only, category, minimum order. Same phone twice: 200, then 409. T35, six at once: 200, 409 × 5. T08: four different messages. `offers.spec.ts` |
| 7 | One source of truth; own total refused and logged (T33); PAN (T13) | PASS / NOT TESTABLE YET: the Razorpay amount (6.5) | Walk: three made-up prices refused, 3 log lines without values; without or with a wrong version of the total 409, with the right one 200; ₹2,09,936 needs the PAN, stored encrypted. `totals.spec.ts`, 2,000 random carts per rule |
| 8 | Gift wrap never pre-ticked; data for the free-delivery bar | PASS | Walk: not offered without a price; `chosen: false` until added, then +₹49; "₹600 more" at ₹399 |

**Checks** (on `f6337a1`; `4e8409a` only adds one type in the base seed and documents, after which types were checked again here and
GitHub ran the rest): backend specs 24 files, 256 tests (58 + 115 + 83); unit 650 / 186 / 72; database 3; `money.ts` 100%; browser 22 of 22
(Cloudflare's robot check imitated); repo scripts 21; types, lint (0 errors), format, pins, audit (0 blocking, 22 accepted), trace
OK; backend builds.

**GitHub:** on `4e8409a` the jobs "Check, unit tests, audit" (red since Task 5.2) and "Secret scan" are green. "Integration tests,
builds, E2E" was still running when this was written and runs again, on the same code, with the commit of this report: see its result
on GitHub. The browser tests run there only on `main` or on a pull request labelled "e2e".

## Phase 5 requirements not yet "done + tested" (24 of 26)

Only OF-01 and OF-02 are complete. For the others the Phase 5 part is done and they wait for a later phase:
- **Pages, Phase 13:** PD-16, CT-03, CT-04, CT-05, CT-06, CT-08, CO-05, CO-08, CO-13, OF-03, T08, T13
- **Payments, Phase 6:** CO-07, CO-15, AD-22, T33, T41
- **Others:** PD-09 and T05 (couriers, 9) · AD-13 (message templates, 10) · AD-08 (reports, 11) · T15 (invoice, 8) · CO-16
  (Form 97, the CA's answer Q16) · T35 (launch run, 14)

## Debt and shortcuts

| Risk | Item | Planned |
|---|---|---|
| **High** | Between the check of the total and the start of the payment a second tab can still change the cart, and Medusa's own order total has no online saving, COD fee or gift wrap. Harmless today: no payment method is switched on. Must be closed before the first payment | Phase 6, ADR 0023 |
| Medium | GitHub's check was red from Task 5.2 to 5.6 and wasn't noticed; the reports of those tasks said all checks passed, which was true only for this machine. Fixed; now a rule in CLAUDE.md | Done |
| Medium | The money code was reviewed only by its author | Independent review after Phase 6 (Prompt Book C.5) |
| Medium | GST on delivery, COD fee and gift wrap, and the rounding, are our assumption | CA, before Phase 8 |
| Medium | Form 97 isn't built: such orders wait for staff | Q16, before launch |
| Medium | Every staff login can change settings and coupons | Phase 11 |
| Medium | Only 10 sample pincodes are loaded, so most addresses are refused | Owner loads the full file |
| Low | Two fixes in the shop's pages (header cart, visitor's address passed on) were tried in a browser but have no automatic test | Phase 13 |
| Low | Hidden ways to pay are saved but not enforced yet | Phase 6 |
| Low | Prices per line in the cart are still Medusa's and can differ from ours by a paisa when a coupon is used | Phase 13 |
| Low | The numbers on the policy pages are plain text and must be changed by hand with the settings | Phase 13 |

## To pass

Only 1b. Either:
- **(a) recommended:** the owner accepts in writing that the four login values stay fixed, for safety, and that the apology coupon
  comes with late payments in Phase 6; `docs/decisions.md` then says so; or
- **(b)** all five become settings now.
