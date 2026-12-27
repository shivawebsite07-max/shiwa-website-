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
| Invoice number | `SJ/26-27/000001` (Q5); a CA looks at it before launch | 8.1 |
| Points for the CA | There is no CA yet (28 Dec 2026). Claude chooses, and a CA checks the list under Task 14.4 before launch. `docs/decisions.md` Part 0, item 12 | 8.1, 8.2, 8.3 say "ask" or "CA to confirm" |
| GST | 3% and HSN 7117 for everything until a CA has looked at it, before launch | 6–13: don't ask |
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
| Direct settlement at Razorpay | Off, seen in test mode (26 Dec 2026): Razorpay pays the bank account by a schedule. `docs/decisions.md` Part 0, item 10 | 7.1, 7.5 |
| Cashback offers in Razorpay's window | Not wanted. Navi's isn't in our list of Offers | 2B.2, 13.3 |
| Policy texts | Wording approved by the owner; a lawyer's check is still recommended | 13.2, 14.4 |

## 2 · Still needed from the owner

Ask each one once, when it is due, and not before. Until then use the placeholder.

| Due | What | Until then |
|---|---|---|
| Before 9.1 | Same-day pincodes | Empty list, so same-day isn't offered |
| Before 10.1 | May the order messages get the better wording listed under Task 10.1? Asked on 26 Dec 2026, no answer yet | Drafts (`apps/backend/src/messaging/order-templates.ts`) |
| Before 10.1 | WhatsApp set-up at Meta and approved templates; a working email account for the shop | Everything lands in the test inbox |
| 10.2 | May a COD customer be offered a payment link with a discount? The task says: ask before building | Not built |
| Before 11.1 | Backup person and their role (Q10) | Owner alone |
| Phase 12 | Date of the independent security review (Q12) | None |
| Before 13.1 | The designer's screens, logo and brand colours | The PRD's palette |
| Before 13.2 | Real data and photos of the first products; are "New" for 30 days, "Bestselling" over 90 days and popular searches from 3 visitors right? | Dummy products; these numbers |
| Before 11.3 | A piece that comes back was checked as "passed" by mistake. Should the owner be able to take the check back? (ADR 0039) | Not possible; the owner refuses the money, and the return stays open |
| Before 13.3 | A replacement arrives damaged too. Does the customer then get money, if they had paid with money at first? Today it becomes store credit, because store credit has paid for it (ADR 0037) | Store credit |
| Before 13.3 | Price of gift wrap with a card, one price per order | Not offered |
| Before 13.3 | May the privacy policy say "registered email or phone number"? May a deletion start at once, without days to change one's mind? | Text unchanged; starts at once |
| Before the domain is connected (Phase 2A gate) | Is the domain bought, and which name is it? The records contradicted each other (second audit, finding 14) | Not bought; `*.pages.dev` |
| Before 14.1 | India Post's full pincode file, loaded with `pnpm pincodes:import` (`docs/pincode-list.md`) | 10 sample pincodes, all others are refused |
| Before 15.1 | Value of the soft-launch thank-you coupon | None |
| Before launch | CA: the whole list under Task 14.4 (the owner looks for a CA first). Lawyer: prior-price wording and the `LAWYER:` notes in `content/policies/`. Partner's signature (Q14) | Orders without a PAN wait for staff; drafts |

Steps on websites and on the owner's computer: PROGRESS.md, "Owner actions outside code".

---

## 3 · By task

### Phase 6, whole phase
- The Prompt Book's "ADR-010" is our 0024 (`docs/adr/0024-checkout-hold-confirmation.md`).
- Where a task text says BullMQ, "Medusa cart completion" or "workflow with compensation", ADR 0024 differs on purpose and wins.
- Razorpay **test** key: saved as a network secret of the cloud environment "shiwa-website" for `api.razorpay.com`. Don't ask for it again. The code can't read
  it there, the proxy adds it: start with `RAZORPAY_KEY_ID=rzp_test_placeholder`, `RAZORPAY_KEY_SECRET=proxy-injected` and `NODE_USE_ENV_PROXY=1`. So the
  callback's signature can only be tried on the owner's computer (same key in its `.env`, then `pnpm razorpay:check`).
- Razorpay's Indian pages: add `.md` to the address. How its test account really behaves: ADR 0025.
- The 15 faults of `docs/reviews/phase-6-review.md` are corrected (ADR 0032). The rule for every new kind of coupon: its line in `discountIsRight()` (`apps/backend/src/offers/rules.ts`), or nobody can pay with it. After an update
  of Medusa run `discount-check.spec.ts` first.
- Scenarios 1 to 10 of `docs/payment-test-script.md` are done, all right (26 Dec 2026, Razorpay's real window, test money): `docs/reviews/phase-6-gate.md`. UPI can't be tried in test mode any more: Task 14.4.
- C.5 is done (25 Dec 2026). It read the money code of Phase 5 only where payments use it.

### Phase 7, whole phase
- Reviewed (C.5) and gate passed (C.4) on 27 Dec 2026: `docs/reviews/phase-7-review.md`, `phase-7-gate.md`, ADR 0039. The chat that built the phase did both. Before real money is used, let a new chat read `src/refunds`, `src/returns`, `src/ledger` and `src/disputes` once more.
- On the owner's computer a Postgres 16 service of Windows answers at port 5432, so `pnpm test:integration` is refused there ("password authentication failed"). Start a Postgres of your own from the same image on another port and set
  `DB_PORT`, `DB_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL` and `REDIS_URL` for the run (26 Dec 2026), or ask the owner whether that service may be stopped.
  With all 750 unit tests at once, two slow ones (`telegram.test.ts`, `gst.test.ts`) can pass their limit of 5 seconds there; alone, or with `--testTimeout 60000`, they pass.
- The owner runs the shop from `~/shiva-jewel` with `pnpm dev:up`, and it reads the files there at once. Work in a separate git worktree, or a half-written file stops the owner's shop (27 Dec 2026).

### Phase 8, whole phase
- The next free ADR number is 0044.
- Reviewed (C.5), all 15 findings corrected (ADR 0043) and gate passed (C.4) on 28 Dec 2026: `docs/reviews/phase-8-review.md`, `phase-8-gate.md`. The chat that built the phase did all of it. Before real money is used, let a new chat read `apps/backend/src/invoicing` and `src/orders/books.ts` once more.
- The owner's computer has 7.5 GB of memory and crashed twice while all tests ran (26 and 28 Dec 2026). Run the big tests on GitHub, here only small ones, one at a time.

### Task 9.1
- Replace `StaticProvider` behind `serviceabilityFrom()` (`apps/backend/src/shipping/serviceability.ts`). Today's delivery dates are our
  own estimate (ADR 0020). T05 again, with real data.
- Check the courier's own limits for the length of an address (`apps/backend/src/lib/address.ts`).

### Task 9.2
- E-way bill (ADR 0043): `needs_eway_bill` stands in `GET /admin/order-ops/:id` and in the answer for packing. The shipment page needs a field for the number of the bill, and the courier gets it.
- What the courier must collect is `checkout_attempt.amount_paise`, not the order's total: store credit may have paid a part (ADR 0036).
- Bookings through our delivery provider (`apps/backend/src/modules/delivery/index.ts`). Medusa's manual provider stays for returns.
- Packing a made-to-order piece first books the finished piece into the stock, otherwise the stock ends below zero (ADR 0024, 2.4).
- Pack one order at a time: Medusa locks several pieces in one call (ADR 0024, E8).

### Task 9.3
- The evidence pack for a dispute needs the courier's number, the tracking history and the proof of delivery (`apps/backend/src/disputes/evidence-page.ts`, ADR 0038).
- What Shiprocket has paid out for cash orders goes through `recordRemittance()` (`apps/backend/src/ledger/by-hand.ts`), its own charges as `shipping_charge` and `cod_charge` with `LedgerService.post()` (ADR 0034). The nightly check is there.
- The hourly check of parcels runs but does nothing (`apps/backend/src/reconciliation/later.ts`): fill it in (ADR 0029).
- The path is `/hooks/courier`, not `/hooks/shiprocket` as in the task text: Shiprocket is said to refuse addresses with its own name.
  Confirm this on its settings page.
- A cash order that gets the status `rto` counts as refused by itself, which leads to the COD block (ADR 0030). Is a parcel also `rto` when the courier made the mistake? Then the staff need a way to take it off the count.
- Returns (ADR 0037): book the reverse pickup when a return is approved (`bookPickup()` in `apps/backend/src/returns/decide.ts`; today the owner gets an alert and books it by hand), put its day into the message, and move the return to "received" when the parcel is here.
  The parcel that goes back to the customer after a failed check too (`noteSentBack()`).

### Task 10.1
- **WhatsApp login codes** (moved here from Task 4.1): the sender "meta" (`apps/backend/src/lib/whatsapp/config.ts`),
  `POST /hooks/whatsapp` with Meta's signature check, and delivery reports in the message log. Login with a phone number is
  built and tested but switched off; so are tracking codes to the order's phone. Read Meta's documentation first (rule 14).
- Wording of the order messages, found while reading them on 26 Dec 2026. Ask the owner first (part 2). Payment not completed: "If money was deducted, it will be refunded automatically" isn't true, because a payment that is found later
  becomes an order: "If money has left your account, please don't pay again. We will check it, and either confirm your order or send the money back." · Cash order received: say after how many hours an order that isn't
  confirmed is cancelled (a setting, 24) · "please tell us": add the shop's phone or email · Paid order cancelled: "usually reaches …", not "will reach …" · Cash order cancelled: "You don't have to pay anything." ·
  Money sent back: the coupon works once, on an order of ₹101 or more, and has no end date.
- Settle templates 4 and 20 (notes there: a link with `#`, texts that are mostly variables).
- Submit the 20 templates (`docs/whatsapp-templates.md`), first `sj_login_otp`. Its text says "5 minutes" fixed, while the
  time is a setting.
- When a real code has arrived on a phone: the owner switches WhatsApp login on (admin → Login codes).
- Messages already go through `queueMessage()` with a log, retries and no double sending. Extend it. ADR 0013 says why Medusa's
  Notification module isn't used; the task text asks for it, so settle that in the plan.
- Telegram alerts must go through the queue too, with their limits in Redis (`apps/backend/src/lib/telegram.ts`).
- Resend's free plan sends 100 emails a day, perhaps too few for codes and orders. Show the owner the numbers. The real sender
  needs the domain.
- Order messages pass `orderId` to `queueMessage()`. Marketing only after `preferencesOf()` says "allowed".

- The email about an order takes the invoice with it: the shop emits `invoice.ready` and `credit_note.ready` with { id, order_id } once the PDF is there (`apps/backend/src/invoicing/files.ts`, ADR 0041); a subscriber must bear it twice.
  `documentPdf()` gives the file, and `src/lib/email.ts` can send files. The queue can't yet. `TODO(Task 10.1)` in the code.

### Task 10.2
- What the customer writes to us by WhatsApp belongs into the evidence pack for a dispute (PRD §11; `apps/backend/src/disputes/evidence.ts`). Today only our own messages are in it.
- The buttons "Confirm" and "Cancel" call `confirmCashOrder()` and `cancelOrder()` (`apps/backend/src/orders/cancel.ts`, ADR 0030). A tap that comes too late throws `MoveRefused`. T14 again with the real button.

### Task 11.1
- Whether a login is the owner's: `apps/backend/src/api/_guards/roles.ts` says yes for everybody. It decides who may enter an own refund amount and who counts as the second person (ADR 0035).
- One line gives roles to all our admin routes: `apps/backend/src/api/_guards/owner-only.ts` lets every staff login through today.
- Secret API keys open nothing under `/admin` (`apps/backend/src/api/_guards/people-only.ts`, ADR 0039). Keep it so, and take Medusa's page for them out of the menu.
- Only the owner may import, export, and change prices, settings, coupons, COD blocks and login limits. Also: mark refunds as sent and close open points (`/admin/refund-requests/:id/done`,
  `/admin/checkout-exceptions/:id/resolve`), which every login may do today. Releasing an order on hold has `ownerOnly` already. Decide who may cancel an order that was paid.
- Opening a customer's bank account, checking it and entering a payout (`/admin/refund-requests/:id/account` and `/paid-out`) are for the owner alone. They go through `ownerOnly` already (ADR 0036); the page mustn't keep the account in the browser.
- The page GST invoices and its export (`/admin/tax-documents`, `/export`) go through `ownerOnly` already; `/admin/tax-documents/:id/file` must stay open to the staff, who print the invoice for the parcel (ADR 0043). The page needs a sentence for staff who get 403.
- A checked way for customers who lost their only email or phone (ADR 0014).
- Addresses typed by staff in the admin aren't checked (ADR 0016).
- Staff login has no limit for wrong passwords (audit of 25 Dec 2026, finding 8). Registering needs an open invitation for the address (`src/auth/staff-invite.ts`).

### Task 11.2
- History of stock changes (AD-02).
- On the page Login codes the last save wins; the page Shop settings already refuses an outdated save.
- Packing (AD-19, ADR 0037): `GET` and `POST /admin/order-ops/:id/packing`, `needs_eway_bill` in the answer must be shown there (ADR 0043); photos with `POST /admin/order-ops/:id/files { purpose: "packing", type, size }` and then `PUT` to the link. Weight in tenths of a gram. Medusa's own "fulfil" button doesn't know the record:
  the screen makes Medusa's parcel after ours.

### Task 11.3
- "Sold in store" (AD-21): `POST /admin/counter-sales` with a new `key` per sale; `choose_one` answers with the sizes. List of customers to call: `GET /admin/cod-calls`, then `confirm` or `cancel` of `/admin/order-ops/:id` (ADR 0030).
- Medusa's own order buttons (cancel, refund, fulfil, returns) are closed: our pages must offer them all (ADR 0028).
- Pages for refunds (AD-16, ADR 0035): list with approve, refuse, try again, "sent by hand", and a form to ask for one (pieces, goodwill, parcel that came back). The API is there, `/admin/refund-requests/...`. The form makes one new `key`
  when it opens, so a double tap asks once. Then rewrite runbook 5 for the pages.
- Screens for orders on hold (AD-17; `GET /admin/order-ops?to_check=true`, `release`), open points (`/admin/checkout-exceptions`). The APIs are ready. T41 with cash orders.
- Returns (AD-06, AD-20, ADR 0037): list `GET /admin/return-requests`, one with the packing record and both sets of photos `GET /admin/return-requests/:id`, steps `approve`, `refuse`, `received`, `check`, `sent-back`, `outcome`. Say on the page that reasons are read by the customer and must hold no personal data.
- One part of a return can be refused while the other goes on (ADR 0039): show each piece with its part of the money. `problem` says what the staff must decide, `outcome` changes only the pieces that are still open. A failed refund of a return is changed there, never by a new refund.

### Task 11.4
- Pages for disputes (`GET /admin/disputes`, the evidence as a button on the order), and names for the new open points `settlement_unknown`, `settlement_differs`, `settlement_correction`, `payment_not_settled` (ADR 0038, runbooks 10 and 11).
- Pages for the ledger: list, days, the month's sheet, adjustments, cash from couriers, taking a row back. The API is there, `/admin/ledger/...` (ADR 0034).
- Page for the regular checks and for "look at this payment" (AD-18): `GET`/`POST /admin/reconciliation-runs`, `POST /admin/payment-checks`. Then rewrite step 2 of runbook 4 for the page.
- Page for payment webhooks (AD-18): the API is `GET /admin/payment-events` with the filters `status`, `type` and `payment_id`; `failed` counts what needs a person.
- Low-stock alert (AD-02); its limit is a setting. Texts of the category pages (PL-06).
- Reports about coupons (AD-08). The number of uses is there.

### Phase 2A, still open
- The gate waits for the domain: site live on it, Resend domain, fixed tunnel (`infra/cloudflare/README-2A.md`, part 10).
- Test alert (`pnpm alert:test`), a Sentry test error and `pnpm tunnel:up` once on the owner's computer.

### Task 2B.2
- The first real payout and the first real dispute show whether ADR 0038 has read Razorpay's documentation rightly: after the first live payout, compare one night's run (`GET /admin/reconciliation-runs?kind=settlements`) with the settlement in the dashboard.
  Is a fee contained in `fee` together with its GST? How does a line look that gives disputed money back? Then record both as fixtures.
- The shop connects to the database as an administrator, who could switch off the rule that the ledger is never changed. Make a restricted user for the shop, without the rights to change or empty `money_ledger` and
  `payment_balance` or to switch triggers off; migrations keep the administrator (ADR 0034).
- No real webhook of Razorpay has ever arrived: `trycloudflare.com` gets none (ADR 0026), and the owner hasn't agreed to a new service (zrok). Prove it on staging with a test payment and a refund,
  **before** live payments are switched on. Does every line of `pnpm razorpay:events` say "event id: yes"? Then correct "Not verified yet" in ADR 0024 and ADR 0026.
- Record a failed and an authorized payment and real webhooks as fixtures (UPI: Task 14.4) (`apps/backend/tests/fixtures/razorpay/README.md`).
- The test page for payments (ADR 0031) needs `DEV_HARNESS=true` and `NEXT_PUBLIC_APP_ENV=staging` on staging, behind Cloudflare Access. Production: both settings must say so, or the build and the start stop.
- Razorpay's window offered "Upto ₹50 cashback on Navi" (UPI, test mode, 26 Dec 2026). The amount stayed ours. It isn't listed under Offers, and the owner doesn't want it: the owner asks Razorpay's support
  before launch to switch it off (`docs/owner-setup.md`, step 6).
- "Direct settlement" was off in test mode. The owner looks once more in live mode (ADR 0024).
- Razorpay's payment page shows a person's name instead of Shiva Jewel: the owner corrects the business or brand name in its dashboard before launch.
- The live shop refuses to start without `RAZORPAY_WEBHOOK_SECRET` (ADR 0026). The webhook in Razorpay's **live** mode is a new one, with its own secret and the 13 events of
  `docs/owner-setup.md`, step 7.
- The live shop also refuses to start without Razorpay's live keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`; ADR 0025). Staging needs test keys.
- The live shop refuses to start without `TRUSTED_IP_HEADER` (backend **and** storefront; our proxy must overwrite it) and the real
  Turnstile keys. Also set `CATALOGUE_IMPORT_DIR`.
- `DATA_ENCRYPTION_KEY` must never change or get lost (`docs/secret-keys.md`).
- R2 keys for the buckets media, private and backups.
- `MEDUSA_BACKEND_URL` must be set when the admin is **built**; otherwise it asks http://localhost:9000 (second audit, 26 Dec 2026).
- Migrate from the same build that is started. The list of finished scripts keeps the file's ending (`.ts` or `.js`); otherwise `/health/ready` answers 503, "migrations".
- The bucket for photos of parcels and returns (`S3_UPLOADS_BUCKET`, `infra/cloudflare/README-2A.md` part 2): make it, set its CORS rule, and try an upload, a look and a deletion once with real storage; so far only a folder was used (ADR 0037).

- Logs (ADR 0042): install `infra/server/journald-shiva-jewel.conf`, give every container `logging: { driver: journald }`, and let Caddy write there too. After a month look with `journalctl --disk-usage` whether 15 GB last for a year. `docs/privacy/retention.md` tells the owner about it.
- The bucket for invoices (`S3_DOCUMENTS_BUCKET`, ADR 0041; `infra/cloudflare/README-2A.md` part 2): a private one of its own, without any rule that deletes old files. The folder `apps/backend/data` (fonts) must be next to the built server. Then open one invoice with real storage.

### Task 2B.3
- Cloudflare clears pages by the tags of `catalogue.revalidate` (ADR 0008).

### Task 2B.5
- **Invoice numbers after a restore** (`docs/runbooks/13-invoice-numbers-after-a-restore.md`, ADR 0043): `restore.sh` must ask for the last numbers that customers have and run `apps/backend/src/scripts/continue-invoice-numbers.ts` **before** the backend starts, because its jobs write invoices at once. Try it in the first drill,
  and write the exact command for the server into runbooks 7 and 13. The same question for the order numbers (`"order".display_id`): after a restore they begin again at the number of the backup, too. Nothing is built for that yet.

### Task 2B.6
- Monitor of the checkout page: address in `infra/cloudflare/README-2A.md`, from Phase 13.

### Task 12.1
- Independent check of the fixes after the Phase 4 gate, of the corrections after the review of Phase 6 and after the second audit (ADRs 0032 and 0033: only their author has looked at them) and of the money code that C.5 didn't read.
- Request limits exist for login, tracking, coupons, pincodes and paying. Missing: reading the totals and the payment status.
- Seven older routes that only show something ignore unknown fields in the address instead of refusing them (rule 8): admin `orders/:id/gift-wrap`, `orders/:id/tax-identity`, `shop-settings`; store
  `auth/methods`, `customers/me/export`, `settings`; `health/ready`. Nothing is read from them, so it does no harm. `noQuery()` in `apps/backend/src/api/_lib.ts` does it.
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
- The tab "Delivery and returns" on the product page only links to `/shipping` and `/returns`. Write its real text from the settings and decision 12 (second audit, finding 5).
- Category banner (PL-06). Product page: pincode box, delivery date, offers, countdown only when the end is real (PD-09, PD-16, OF-03).
- The line about the source of the pincode list on the terms page (`docs/pincode-list.md`).

### Task 13.3
- Use `apps/storefront/src/lib/data/payment.ts` (start, report, status, finish) and `src/modules/dev/checkout-harness/razorpay-window.ts` for the payment step (ADR 0031). Afterwards: is the test page still needed on staging? If not, remove it with its route.
- The payment step of checkout only says that online payment isn't open yet (`apps/storefront/src/modules/checkout/components/payment/index.tsx`). Build the ways to pay, Razorpay's
  window and the review of the order. The starter's Stripe and Adyen code is gone. `POST /store/carts/:id/pay` gives everything for the window; pass `timeout_seconds` as `timeout`
  and `hidden_methods` as `config.display.hide` (ADR 0027). While a payment runs, the quantity of the same piece can't be raised: send the customer to payment or let them remove it.
- The 15 minutes count from the first tap on Pay. Somebody who comes back shortly before the end gets a window that closes after a few seconds (`timeout_seconds`). Show the time that is left, and when it is
  nearly over, let them wait for a new start instead.
- Login: designed screens for **email and WhatsApp**, "log out of all devices", add or change a phone or email.
- PAN field: until it exists, orders above ₹2 lakh can't be paid (ADR 0021).
- Gift-wrap button (never pre-ticked), list of coupons, bar for free delivery, delivery dates, COD fee next to the choice of payment.
- Line prices in the cart are Medusa's and can differ by a paisa when a coupon is used; take them from our totals.
- Too many pieces in the cart: the customer reads Medusa's sentence "Some variant does not have the required inventory". Write our own, with the number that is left (CT-05). And a quantity chosen before
  the page has finished loading is lost without a word: keep the list closed until then.
- Tests in a real browser for the cart in the header and for the visitor's address being passed on.
- Name gift cards (the text on a gift) in the privacy notice, and add the date to `notice.ts`.

- Messages about orders have no "View order" link yet (`apps/backend/src/messaging/order-templates.ts`).
- Order pages and `/pay` (the page of the reminder's link) work but have the starter's look. After Razorpay's window: `POST /store/carts/:id/payment-callback`, then `GET …/payment-status` until it says
  `confirmed`, then the guest's pass (`POST …/order-access`) and forget the cart's cookie. With cash the answer of `pay` has the order already; `order: null` means it is still being made.
- The test page goes on showing "Cancel order" and "Keep order" after an order is cancelled. The real page mustn't.
- Cancelling (OP-04) works in the account. A guest with the pass may do it too, but the page has no button for guests yet.

- Store credit (ADR 0036): a box "Use my store credit (₹…)", never ticked before (`POST /store/carts/:id/store-credit { use }`). `totals.store_credit` is null for guests. When `to_pay_paise` is 0, `pay` gives an order and no Razorpay.
- Returns (T18, ADR 0037): `GET` and `POST /store/orders/:id/returns`; everything the page shows comes from there, also the sentences why something isn't possible. Photos first with `POST …/return-files`, then `PUT` to the link. 401 `login_needed`: store credit and exchanges need an account.
  An exchange that waits for money has `exchange.cart_id`: open the checkout with it (`totals.is_exchange`: no coupon, no cash, nothing can be changed).
- Name the photos and videos of returns and of our packing in the privacy notice (kept 6 months), and add the date to `notice.ts`.
- Videos of customers keep the hidden notes of their phone (place, model); photos lose them (ADR 0037). Either say so next to the upload, or ask the owner for a package that takes them out.

### Task 13.4
- Order page and account show the invoice and credit notes (`apps/storefront/src/modules/order/components/tax-documents`), with the starter's look. The page for tracking (TR-01) must show them too: `GET /store/orders/:id/tax-documents`, with the guest's pass.
- The logo on the PDFs is a place holder with "SJ" (`start()` in `apps/backend/src/invoicing/pdf.ts`). Put the real one in when the owner has it.
- Store credit in the account: balance and list (`GET /store/customers/me/store-credit`). Order page: the refunds, and for a cash order the choice (`GET` and `POST /store/orders/:id/money-back`), store credit first. The answer 401 `login_needed` means: ask a guest to log in or register.
- "Delete my account" must say how much store credit will be lost, before the customer confirms (`store_credit_paise` in the answer of `GET /store/customers/me/delete-request`).
- Name the UPI ID and bank account for refunds in the privacy notice, with the date in `notice.ts`.
- Old product addresses answer with a 301 from our redirect list (T26).
- Cookie banner: the API exists (GL-06). The server forgets a visitor's choice after 12 months (ADR 0042): the cookie must end then too, and the banner asks again. Name the 12 months in the privacy notice, with the date in `notice.ts`.

### Task 14.1
- WhatsApp login must be proven on a real phone.

### Task 14.2
- Many buyers of the same piece in the same second wait in one queue, 4 seconds at most; the rest is told to try again. On the owner's computer 13 to 15 of 20 got through. Measure it on the
  real server (finding 22 of `docs/reviews/phase-1-5-second-audit.md`).
- Stop the server while a returned piece goes back into the stock (`restock()` in `apps/backend/src/returns/check.ts`, ADR 0039): one piece is then missing in the count, on purpose. Is a line in the daily list worth it?

### Task 14.4
- **A CA must look at these points before the shop goes live** (the owner, 28 Dec 2026: no CA yet). Until then the shop does what stands in brackets. An invoice is never changed once it is made, so this comes before the first real order:
  1. GSTIN and legal name as on the GST certificate (Q6). 2. HSN 7117 and 3% for the jewellery (Q13; so built). 3. Delivery, COD fee and gift wrap (Q4; 3% and 7117, like the jewellery). 4. The four points at the end of `docs/pricing.md` (so built).
  5. Number and look of the invoice (Q5; `SJ/26-27/000001`). 6. A QR code on the invoice (none). 7. How long invoices are kept (72 months). 8. Form 97, and how long PANs are kept (Q16; orders without a PAN wait for staff).
  9. Store credit as a way of paying, not a discount (ADR 0036; so built).
  10. Credit notes (ADR 0040): their own numbers (`CN/26-27/000001`); worth exactly what goes back, so the pickup fee of ₹99 that is kept stays taxed; one for each part when an order was paid in two ways. 11. Goodwill money: a credit note that doesn't
  lower the GST (Shop settings → GST invoices can change it). 12. A paid order that is cancelled before packing: invoice and full credit note. 13. A cash parcel that nobody took: full credit note, though nothing was paid. 14. A lost dispute: no credit
  note, the sale stands. 15. Money paid twice or too late: no invoice and no credit note, it was never a sale. 16. No signature on invoices and credit notes, only "made by computer". 17. The columns of the monthly files (admin → GST invoices); sales to
  other states above ₹1 lakh one by one. 18. The e-way bill counts from ₹50,000 of the whole invoice.
  19. Goodwill was paid, and later everything comes back: the last credit note is worth the whole invoice and lowers the GST of the goodwill too (ADR 0043; so built). 20. A credit note after 30 November of the next financial year can't lower the GST any more (the shop doesn't look at the date).
  21. What a customer gets when the name or address on an invoice is wrong (nothing is built; an invoice can't be changed). 22. Numbers that are left out after a backup was brought back, and a second invoice for the same purchase (runbook 13; the sheet "documents-issued" counts them).
- UPI has never been tried: since 28 Feb 2026 nobody can type in a UPI ID (NPCI), and Razorpay's QR code and UPI apps only work in live mode. Among the real ₹1 orders of this gate: UPI by QR code on a computer **and** with a UPI
  app on a phone. Check the amount, the order, and what happens when the customer comes back from the app. Record the payment as a fixture (`apps/backend/tests/fixtures/razorpay/README.md`).
- Runbook: after a restore, repeat the deletions made since that backup (ADR 0017), and raise the invoice numbers first (runbook 13).
- The PDF of the first real invoice and credit note: show them to the CA together with the list above (Shop settings → GST invoices has seller, goodwill and the accountant's email).
- No order may wait for Form 97 without the owner knowing how to finish it (Q16, `apps/backend/src/checkout/tax-identity.ts`).

### Task 16.4
- Switch, tunnel path `/hooks/cashfree` and a guard against live keys are prepared. Confirm how Cashfree's test keys look
  (`apps/backend/src/lib/live-key-guard.ts`).

### Task 16.6
- The same `WhatsAppSender` pattern and the same limits as the other codes. Only if more than about 5% of logins fail (decision 24).

### No task yet
- Names on an invoice in other scripts than Latin and Hindi (Tamil, Bengali …) are printed with question marks, because the font doesn't have them (ADR 0041). The saved invoice has the right name. More Noto fonts would cure it.
- Medusa's own search index doesn't notice changes of price lists or sales channels (`apps/backend/src/search/product.ts`). Our listing and
  search don't use it (ADRs 0008, 0011). Look at it only if that changes.
