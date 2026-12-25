# Left for later: what each future task must pick up

Every task runs in a new chat that remembers nothing. This list is that memory. It holds what was postponed, sorted by the
task that must do it, and what the owner has already answered.

**At the start of a task**
1. Read part 1, part 2, and in part 3 your own task **and** the "whole phase" lines above it.
2. Name every line for your task in your plan. Each one is part of the task, although the Prompt Book doesn't mention it.
3. Never ask what part 1 answers. From part 2, ask only what is due now, once. No answer: use the placeholder and carry on.
4. Where the Prompt Book's task text and this list differ, this list is newer. Say so in the plan; don't ask again.

**At the end of a task**
1. Remove the lines that are done (Git keeps them). A line that is only partly done stays, with what is left.
2. Postponed something, or found something for later? Add it under the task that must do it, with what exists already.
3. The owner answered something? Write it in `docs/decisions.md` the same day, and move it here from part 2 to part 1.
4. A `TODO` in the code names its task (`TODO(Task 6.5): …`) and its file is listed here under that task.
   `python3 docs/tools/check_later.py` checks this, also on GitHub.

---

## 1 · Already answered: don't ask again

The 24 decisions and all numbers are in `docs/decisions.md`. These are the ones a task text still tells you to ask, or gets wrong:

| Subject | The owner's answer | A task that would ask or differ |
|---|---|---|
| Login codes | Email **and** WhatsApp. Email works now; WhatsApp is switched on in Phase 10. One account, two ways in | 10.1, 13.3 (its text names only WhatsApp) |
| WhatsApp set-up at Meta | The owner does it in Phase 10, not earlier. Must work before the launch gate | 6–9 |
| Login limits, 5 minutes, 5 tries, 30 days, order pass 30 minutes | Agreed; all can be changed in admin | 12.1 |
| Tracking an order | Status with order number + phone; details after a code | 13.3 |
| Store credit | Never expires (Q3) | 7.3 says "ask me" |
| Coupons | One per order, together with the online saving (Q2). Free delivery is checked after the coupon, without the online saving (Q1) | 6.6, 13.3 |
| Abandoned guest carts | Anonymised after 90 days (Q8) | 8.3 says "ask me for N" |
| Invoice number | `SJ/26-27/000001`; the CA confirms (Q5) | 8.1 |
| GST | 3% and HSN 7117 for everything until the CA answers. The owner put the CA off to before Phase 8 | 6–7: don't ask |
| Legal name, GSTIN, grievance officer, support hours | Given (Q6, Q7, Q11): `docs/decisions.md` Part 4, `content/site.json` | 8.1, 10.1, 13.1 |
| Returns | 7 days; exchange or credit, refund only for damaged or wrong pieces; ₹99 pickup for change of mind; earrings excluded except when damaged or wrong | 7.4 |
| Refund approval | Up to ₹2,500 one person, above it two; COD payouts always the owner | 7.2 |
| Real silver or gold | No. Refused in import and admin (Q9) | 13.2, 17 |
| Prior price | Lowest price of the 30 days before the sale began | 13.2 |
| Products | The 20 dummy products stay until Phase 13 | 6–12 |
| Domain | Connected last, before launch. Until then `*.pages.dev` and the quick tunnel | 6.3, 9.3, 10.2 |
| Server | Bought in Phase 2B only. Until then "staging" means the owner's computer | 6–11 |
| Email sending | Gmail SMTP for now, an address on the domain before launch | 10.1 |
| GitHub | Public repository on the owner's personal account | 2B.4 |
| Uptime monitor | UptimeRobot, free plan | 2B.6 |
| New packages | BullMQ, `csv-parse`, `yauzl` and `sharp` are allowed. Any other new package: ask | all |
| Second gateway | Razorpay alone at launch; Cashfree in Task 16.4 | 6.2 |
| Security test (VAPT) | Before launch if the budget allows, otherwise before the first festive sale (decision 5) | 14.3 |
| Checkout design (ADR 0024) | Accepted, code may start; the review before the code is skipped. Safety lock on Medusa's stock tables: yes. Missing order moves: added. Money confirmed after the order closed (60 minutes): Razorpay sends it back, no order. `docs/decisions.md` Part 0, item 9 | 6.2, 6.4, 6.5, 6.7 |
| Policy texts | Wording approved by the owner; a lawyer's check is still recommended | 13.2, 14.4 |

## 2 · Still needed from the owner

Ask each one once, when it is due, and not before. Until then use the placeholder.

| Due | What | Until then |
|---|---|---|
| Before 8.1 | CA: the four points at the end of `docs/pricing.md`, the GSTIN and rates (Q4, Q13), the invoice number (Q5), how long invoices are kept, whether a QR code is needed on the invoice | 3% and HSN 7117 everywhere; 72 months; no QR code |
| Before 9.1 | Same-day pincodes | Empty list, so same-day isn't offered |
| Before 10.1 | WhatsApp set-up at Meta and approved templates; a working email account for the shop | Everything lands in the test inbox |
| 10.2 | May a COD customer be offered a payment link with a discount? The task says: ask before building | Not built |
| Before 11.1 | Backup person and their role (Q10) | Owner alone |
| Phase 12 | Date of the independent security review (Q12) | None |
| Before 13.1 | The designer's screens, logo and brand colours | The PRD's palette |
| Before 13.2 | Real data and photos of the first products; are "New" for 30 days, "Bestselling" over 90 days and popular searches from 3 visitors right? | Dummy products; these numbers |
| Before 13.3 | Price of gift wrap with a card, one price per order | Not offered |
| Before 13.3 | May the privacy policy say "registered email or phone number"? May a deletion start at once, without days to change one's mind? | Text unchanged; starts at once |
| Before 14.1 | India Post's full pincode file, loaded with `pnpm pincodes:import` (`docs/pincode-list.md`) | 10 sample pincodes, all others are refused |
| Before 15.1 | Value of the soft-launch thank-you coupon | None |
| Before launch | CA: Form 97 and how long PANs are kept (Q16). Lawyer: prior-price wording and the `LAWYER:` notes in `content/policies/`. Partner's signature (Q14) | Orders without a PAN wait for staff; drafts |

Steps on websites and on the owner's computer: PROGRESS.md, "Owner actions outside code".

---

## 3 · By task

### Phase 6, whole phase
- The next free ADR number is 0027. The Prompt Book's "ADR-010" is our 0024 (`docs/adr/0024-checkout-hold-confirmation.md`).
- Where a task text says BullMQ, "Medusa cart completion" or "workflow with compensation", ADR 0024 differs on purpose and wins.
- Razorpay **test** key: saved as a network secret of the cloud environment "shiwa-website" for `api.razorpay.com`. Don't ask for it again. The code can't read
  it there, the proxy adds it: start with `RAZORPAY_KEY_ID=rzp_test_placeholder`, `RAZORPAY_KEY_SECRET=proxy-injected` and `NODE_USE_ENV_PROXY=1`. So the
  callback's signature can only be tried on the owner's computer (same key in its `.env`, then `pnpm razorpay:check`).
- Razorpay's Indian pages: add `.md` to the address. How its test account really behaves: ADR 0025.
- After the phase: Prompt Book C.5 in a new chat. It must also read ADR 0024 (first 3.3 and E9): the owner skipped the review before the code. The money code of Phase 5 has only been checked by its author.

### Task 6.4
- The job of every minute exists (`apps/backend/src/jobs/checkout-timers.ts`): add the end of holds there. It works on payment webhooks for up to 45 seconds, so holds go first.
- `startPayment` calls `openAttempt()` (`apps/backend/src/checkout/attempts.ts`) in its transaction with `grand_total_paise` and `version` of `computeCheckoutTotals()`, then makes Medusa's session with
  `{ attempt_id }`. It takes over the checks of `checkTotalBeforePayment` (`apps/backend/src/api/_middlewares.ts`). ADR 0025.
- `checkout_attempt` (`apps/backend/src/modules/checkout/models/attempt.ts`) still needs the snapshot with its privacy rules, and a foreign key to `checkout_hold`.
- The answer to the browser needs the public key id for Razorpay's window; the payment session doesn't hold it.
- Close the second-tab race: pieces, prices and coupon stay fixed while a payment is held.
- `holdCoupon()` runs at the start of an online payment. Move it to where the stock is held, for cash too. After a failed or
  expired payment call `releaseCoupon()` (`apps/backend/src/offers/cart-coupon.ts`; built and tested, not called yet).
- Apply the bestseller buffer in the reservation too (ADR 0008).
- Hidden ways to pay (Shop settings → Switches) are saved but not enforced. Enforce them on the server (AD-22).
- Refuse an order without an address. Medusa allows it.
- `startPayment` first finishes an older hold of the cart that stopped halfway (ADR 0024, 2.1; test N15).
- The new routes with owner, input and limits: ADR 0024, 2.7. The guard must refuse a piece without a stock row (2.4).
- `version` of the total must also cover the delivery address (ADR 0024, 2.2).
- Redis locks: one piece per call, nested and sorted. Several keys in one call block each other in Medusa 2.25.1 (ADR 0024, E8).
- The guard on Medusa's stock tables: a trigger, allowed by the owner (ADR 0024, 2.4). A plain CHECK would stop the last piece from being shipped.

### Task 6.5
- `confirmOrderFromPayment()` (`apps/backend/src/checkout/confirm-payment.ts`) has its reading half: it asks Razorpay and judges. Add steps C2 to C7 and `source`. Until then a payment
  that is right stops with `TryLater`, stays open in `payment_event`, and is `failed` after about 4 hours. Work through such rows once 6.5 is done (set them to `open`).
- T29 to the end: the same event 3 times gives one order, one ledger row, one message. A hold that stopped halfway and unpaid orders of 60 minutes go into
  `apps/backend/src/jobs/checkout-timers.ts`.
- The route for the browser's callback: `checkCallback()` is ready (`apps/backend/src/checkout/razorpay-callback.ts`). A payment with the verdict `paid` goes to
  `confirmOrderFromPayment`; a wrong signature and an order of another cart are noted (`security-log.ts`).
- One cart, one order: afterwards the cart is always closed, later pieces go to a new cart (ADR 0024, 2.2).
- Only a clear "not enough stock" counts as sold, never a technical error. A coupon's use is recorded even above its limit (ADR 0024, 3.3, 3.4).
- Never refuse a paid order: replace `holdCouponForOrder` (`apps/backend/src/api/_middlewares.ts`, ADR 0022).
- Save with the order: all amounts of the total, the GST per line, gift wrap and card text, delivery fee and promised date.
  Invoices print these numbers unchanged (ADR 0019).
- Use our own order status for tracking and for "is this order still open" (`apps/backend/src/orders/find-for-tracking.ts`,
  `apps/backend/src/privacy/person.ts`).
- Order numbers: messages and tracking already show and accept `SJ10482`, which is Medusa's own running number with "SJ".
- Hold orders with a reason from `src/checkout/signals.ts` and alert the owner (AD-17). The reasons are worked out already.
- Order and account pages still show Medusa's totals; show the saved ones.
- "Delete my data" and the export must know every new table with personal data (`src/privacy`, test T25).
- Close `/store/carts/:id/complete`, `/store/payment-collections` and Medusa's admin buttons for orders, payments, returns and
  reservations (ADR 0024, section 5; `apps/backend/src/api/_guards/access.ts`).

### Task 6.6
- An online payment that comes through after the customer ordered with cash, and money for a closed hold next to a newer one: both `duplicate`
  (ADR 0024, 3.2 and 3.4; tests N7, N16).
- Late payment on a sold piece: `giveApologyCoupon()` is ready and gives one coupon per payment
  (`apps/backend/src/offers/apology.ts`; ₹100, a setting). Missing: the call and the message (T32).

### Task 6.7
- Razorpay lists at most 100 payments per page: read all pages. Check that `from` and `to` go by the start of a payment (ADR 0024, section 6).

### Task 6.8
- "Place order" and the counter sale tapped twice sell once (ADR 0024, 2.7; test N15).
- Placing a cash order asks `checkCart()` again. The way is the start of a payment: `apps/backend/src/api/_middlewares.ts`.
- Note phone, address and connection for the order checks, also for cash orders (same file, AD-17).
- Count earlier cash orders (`apps/backend/src/checkout/facts.ts`). Today every one counts as the first.
- Medusa's discount of a coupon that is only for online payment must be removed from a cash order (ADR 0023).
- COD must stay possible while online payment is switched off (T41).
- The WhatsApp buttons come in 10.2; build the service they will call.

### Task 6.9
- A real message from Razorpay. The owner's trial of 25 Dec 2026 got none through the `trycloudflare.com` tunnel (ADR 0026), so don't repeat it that way. Razorpay names the
  tunnel zrok: a new service with an account, so check it and ask the owner first. Otherwise it waits for the server (2B.2). Then: does every line of `pnpm razorpay:events` say
  "event id: yes", also for a refund? Correct "Not verified yet" in ADR 0026 and ADR 0024.
- Until then a payment on the owner's computer is only confirmed by the browser's callback and by asking Razorpay (6.5, 6.7): both must work without any webhook.
- UPI in test mode: on a payment link the owner got "invalid UPI ID", cause unknown. Razorpay's test ID is `success@razorpay`. Try it in our own checkout.
- Record real test payments (paid, failed, authorized, refunded) as fixtures instead of the documentation's examples
  (`apps/backend/tests/fixtures/razorpay/README.md`), and try the callback's signature with the real test secret on the owner's computer.
- Owner's dashboard: does the account settle directly (ADR 0024, "Not verified yet")?

### Task 7.2
- `refundPayment` of the Razorpay provider refuses until then (`apps/backend/src/modules/razorpay/service.ts`).
- Razorpay refused the full refund of a ₹1 test payment with only "invalid request sent" (400), and took one of ₹10 later. Probably the balance was too low after its fee.
  Such a refund must stay open, be tried again and alert the owner; its text doesn't give the reason.
- Carry out the refund requests that 6.6 saves (`duplicate`, `sold_out`). Until then the owner refunds in Razorpay's dashboard. The key has at least
  10 characters, only letters, digits, `-` and `_`; repeat with the same body; 409 means "still working" (ADR 0024).
- Refund webhooks are saved and `noted` (`apps/backend/src/checkout/process-event.ts`): compare them with our refunds, by asking Razorpay how the refund is now. T39 for refunds.

### Task 7.3
- Fill in the waiting rule in `apps/backend/src/privacy/retention.ts`: bank details go when the refund is paid.

### Task 7.4
- Medusa's own returns are switched off on purpose: there the browser sets the price (`apps/backend/src/api/_guards/access.ts`,
  ADR 0015). Build ours, with a check in `ownership.ts`. Some older notes say "returns in Phase 8"; they mean this task.
- "Delete my data" must wait for open refunds and returns: extend `ordersOf()` (`apps/backend/src/privacy/person.ts`).
- Remind the owner of guest orders that were never closed. They keep the address (ADR 0017).

### Task 8.1
- The invoice number of a paid order is taken in step C6 of the confirmation (ADR 0024, 3.3). Decide when a cash order gets its number.
- Print the GST saved with the order, never Medusa's tax. Refuse an invoice when the state of delivery isn't known (ADR 0019).
- The invoice keeps its own copy of the buyer's name, address and state, because "Delete my data" empties the order (ADR 0017).
- The PAN is in `tax_identity`, encrypted. It is kept as long as the invoice (ADR 0021).
- An order that is edited later loses its coupon in Medusa (ADR 0022): decide what the invoice then shows.

### Task 8.2
- An invoice needs a check in `ownership.ts` (ADR 0015). Order page, account and tracking show it (AC-05, TR-01).

### Task 8.3
- Fill in the rules that still wait in `apps/backend/src/privacy/retention.ts`: invoices 72 months, server logs 1 year, return photos
  6 months, guests' carts 90 days.
- Decide an end date for the consent rows of anonymous visitors (ADR 0017).
- Run T25 again with invoices.

### Task 9.1
- Replace `StaticProvider` behind `serviceabilityFrom()` (`apps/backend/src/shipping/serviceability.ts`). Today's delivery dates are our
  own estimate (ADR 0020). T05 again, with real data.
- Check the courier's own limits for the length of an address (`apps/backend/src/lib/address.ts`).

### Task 9.2
- Bookings through our delivery provider (`apps/backend/src/modules/delivery/index.ts`). Medusa's manual provider stays for returns.
- Packing a made-to-order piece first books the finished piece into the stock, otherwise the stock ends below zero (ADR 0024, 2.4).
- Pack one order at a time: Medusa locks several pieces in one call (ADR 0024, E8).

### Task 9.3
- The path is `/hooks/courier`, not `/hooks/shiprocket` as in the task text: Shiprocket is said to refuse addresses with its own name.
  Confirm this on its settings page.
- A returned parcel calls `recordRefusal()` (`apps/backend/src/checkout/signals.ts`), which counts towards the COD block.

### Task 10.1
- **WhatsApp login codes** (moved here from Task 4.1): the sender "meta" (`apps/backend/src/lib/whatsapp/config.ts`),
  `POST /hooks/whatsapp` with Meta's signature check, and delivery reports in the message log. Login with a phone number is
  built and tested but switched off; so are tracking codes to the order's phone. Read Meta's documentation first (rule 14).
- Submit the 19 templates (`docs/whatsapp-templates.md`), first `sj_login_otp`. Its text says "5 minutes" fixed, while the
  time is a setting.
- When a real code has arrived on a phone: the owner switches WhatsApp login on (admin → Login codes).
- Messages already go through `queueMessage()` with a log, retries and no double sending. Extend it. ADR 0013 says why Medusa's
  Notification module isn't used; the task text asks for it, so settle that in the plan.
- Telegram alerts must go through the queue too, with their limits in Redis (`apps/backend/src/lib/telegram.ts`).
- Resend's free plan sends 100 emails a day, perhaps too few for codes and orders. Show the owner the numbers. The real sender
  needs the domain.
- Order messages pass `orderId` to `queueMessage()`. Marketing only after `preferencesOf()` says "allowed".

### Task 11.1
- One line gives roles to all our admin routes: `apps/backend/src/api/_guards/owner-only.ts` lets every staff login through today.
- Only the owner may import, export, and change prices, settings, coupons, COD blocks and login limits.
- A checked way for customers who lost their only email or phone (ADR 0014).
- Addresses typed by staff in the admin aren't checked (ADR 0016).
- Staff login has no limit for wrong passwords. Anybody can register an address at `POST /auth/user/emailpass/register`: no access, but the invitation of the real person then fails. Allow it only with a valid
  invitation (audit of 25 Dec 2026, findings 7 and 8).

### Task 11.2
- History of stock changes (AD-02).
- On the page Login codes the last save wins; the page Shop settings already refuses an outdated save.

### Task 11.3
- From Task 6.5 on, Medusa's own order buttons (cancel, refund, fulfil, returns) are closed: our pages must offer them all (ADR 0024, section 5).
- Screen for orders on hold (AD-17). T41 with cash orders.

### Task 11.4
- Page for payment webhooks (AD-18): the API is `GET /admin/payment-events` with the filters `status`, `type` and `payment_id`; `failed` counts what needs a person.
- Low-stock alert (AD-02); its limit is a setting. Texts of the category pages (PL-06).
- Reports about coupons (AD-08). The number of uses is there.

### Phases 1 to 5, still open (audit of 25 Dec 2026)
Findings, evidence and fixes: `docs/reviews/phase-1-5-audit.md`. Items 1 to 3 are corrected on the branch of Phase 6; after its merge `review-phase1-5.spec.ts` must be green (its last test
starts the payment on the old route: use `/store/carts/:id/pay` there). Not corrected anywhere yet, **before Phase 7 starts**:
- Finding 4: refuse a price below ₹1, for a product, a variant and a price list (`apps/backend/src/catalogue/mrp-check.ts`, `apps/backend/src/workflows/hooks/catalogue-rules.ts`,
  `checkPriceListPrices` in `apps/backend/src/api/_middlewares.ts`), and report one in the nightly check.
- Finding 5: Medusa's error handler and Sentry get the database's statement with name, email and street (`reportingErrorHandler` in `apps/backend/src/api/middlewares.ts`). Give both only the kind of the error.
- Findings 10 to 12: what `COOKIE_SECRET` really resets (`docs/secret-keys.md`), the fourth letter of a PAN, weak secrets also refused by `APP_ENV`.

### Phase 2A, still open
- The gate waits for the domain: site live on it, Resend domain, fixed tunnel (`infra/cloudflare/README-2A.md`, part 10).
- Test alert (`pnpm alert:test`), a Sentry test error and `pnpm tunnel:up` once on the owner's computer.

### Task 2B.2
- If 6.9 didn't get a real webhook from Razorpay: prove it on staging with a test payment and a refund, **before** live payments are switched on.
- Razorpay's payment page shows a person's name instead of Shiva Jewel: the owner corrects the business or brand name in its dashboard before launch.
- The live shop refuses to start without `RAZORPAY_WEBHOOK_SECRET` (ADR 0026). The webhook in Razorpay's **live** mode is a new one, with its own secret and the 13 events of
  `docs/owner-setup.md`, step 7.
- The live shop also refuses to start without Razorpay's live keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`; ADR 0025). Staging needs test keys.
- The live shop refuses to start without `TRUSTED_IP_HEADER` (backend **and** storefront; our proxy must overwrite it) and the real
  Turnstile keys. Also set `CATALOGUE_IMPORT_DIR`.
- `DATA_ENCRYPTION_KEY` must never change or get lost (`docs/secret-keys.md`).
- R2 keys for the buckets media, private and backups.

### Task 2B.3
- Cloudflare clears pages by the tags of `catalogue.revalidate` (ADR 0008).

### Task 2B.6
- Monitor of the checkout page: address in `infra/cloudflare/README-2A.md`, from Phase 13.

### Task 12.1
- Independent check of the fixes after the Phase 4 gate and of the money code, if C.5 hasn't covered them.
- Request limits exist for login, tracking, coupons and pincodes. Missing: reading the totals.
- Checking for many orders from one phone or connection exists (`src/checkout/signals.ts`); don't build it twice.

### Task 12.3
- Source maps for Sentry, so errors in the browser can be read (ADR 0006).

### Task 12.4
- Already there: secret scan, dependency audit, actions pinned by SHA. The accepted `tar` finding must be reviewed before 21 Mar 2027.

### Phase 13, whole phase
- The APIs are ready. The status column in `docs/requirements-trace.md` says for each ID what the page still needs.
- Every page asks for totals and sends their version when a payment starts; calls carry `callerHeaders()` (ADR 0023).
- Numbers on the policy pages are plain text and don't follow Shop settings.

### Task 13.1
- Announcement bar and footer read `GET /store/settings` and `content/site.json` (GL-02, GL-05).

### Task 13.2
- Real products replace the 20 dummy ones.
- A subscriber for `catalogue.revalidate`, so changes show at once (`apps/backend/src/catalogue/events.ts`, ADR 0008).
- Category banner (PL-06). Product page: pincode box, delivery date, offers, countdown only when the end is real (PD-09, PD-16, OF-03).
- The line about the source of the pincode list on the terms page (`docs/pincode-list.md`).

### Task 13.3
- The payment step of checkout only says that online payment isn't open yet (`apps/storefront/src/modules/checkout/components/payment/index.tsx`). Build the ways to pay, Razorpay's
  window and the review of the order. The starter's Stripe and Adyen code is gone.
- Login: designed screens for **email and WhatsApp**, "log out of all devices", add or change a phone or email.
- PAN field: until it exists, orders above ₹2 lakh can't be paid (ADR 0021).
- Gift-wrap button (never pre-ticked), list of coupons, bar for free delivery, delivery dates, COD fee next to the choice of payment.
- Line prices in the cart are Medusa's and can differ by a paisa when a coupon is used; take them from our totals.
- Tests in a real browser for the cart in the header and for the visitor's address being passed on.
- Name gift cards (the text on a gift) in the privacy notice, and add the date to `notice.ts`.

### Task 13.4
- Old product addresses answer with a 301 from our redirect list (T26).
- Cookie banner: the API exists (GL-06). Decide when a choice of an anonymous visitor ends.

### Task 14.1
- WhatsApp login must be proven on a real phone.

### Task 14.4
- Runbook: after a restore, repeat the deletions made since that backup (ADR 0017).
- No order may wait for Form 97 without the owner knowing how to finish it (Q16, `apps/backend/src/checkout/tax-identity.ts`).

### Task 16.4
- Switch, tunnel path `/hooks/cashfree` and a guard against live keys are prepared. Confirm how Cashfree's test keys look
  (`apps/backend/src/lib/live-key-guard.ts`).

### Task 16.6
- The same `WhatsAppSender` pattern and the same limits as the other codes. Only if more than about 5% of logins fail (decision 24).

### No task yet
- Medusa's own search index doesn't notice changes of price lists or sales channels (`apps/backend/src/search/product.ts`). Our listing and
  search don't use it (ADRs 0008, 0011). Look at it only if that changes.
