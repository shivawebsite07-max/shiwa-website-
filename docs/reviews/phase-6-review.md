# Phase 6: independent review and extra tests (Prompt Book C.5)

25 Dec 2026, code of commit `594aece` (after it only documents changed). **Nothing has been corrected yet**: both prompts, C.4 and C.5, forbid it. The
owner decides first.

Three looks at the same code:
- **Reviewer:** a separate Claude that didn't write the code and got only the text of C.5. Findings marked R.
- **Author:** 16 more directed cases, a random test, and the running shop with hard stops. Findings marked A.
- **Check:** the author has read and repeated every finding of the reviewer. All tests listed here fail for the reason given.

The shop isn't live and has only test keys, so nobody has lost money.

## Findings

The tests are in `apps/backend/integration-tests/http`: `review-phase6.spec.ts` (R) and `phase6-edges.spec.ts` (A). The three that depend on timing make Medusa's gap 0.4 seconds long (`integration-tests/helpers/slow-discounts.ts`); without that help the gap was hit in all but 1 of about 20 tries. They are marked `it.failing` ("known to fail"): GitHub stays green, and the
day a fault is corrected its test turns red until the word `.failing` is taken away. Paths are below `apps/backend/src`.

| # | Severity | What happens | Where | Test | Correction |
|---|---|---|---|---|---|
| 1a R | **Blocker** | **Far too little is paid.** A cart with a 10% coupon goes from 10 pieces to 1, and Pay is tapped in the same moment. Medusa saves the new quantity first and the new discount a moment later; in between, one piece has the discount of ten. A necklace of ₹1,500 was sold for ₹79 online. The same with cash: ₹128 instead of ₹1,399 (A). Only normal calls of a browser are needed | `checkout/totals.ts:115` `bringUpToDate` asks only *whether* there is a discount, not whether it is right; `offers/facts.ts:20` `cartLines` | "BLOCKER 1, T33"; "cash on delivery: the quantity changes …" | Read the cart under the lock that Medusa uses for changes. And check the discount ourselves against the coupon and the quantity; if it differs, no payment |
| 1b R | **Blocker** | Coupon A is swapped for coupon B in the moment of Pay: the customer pays with A's discount, but B is noted as used. A coupon "once per customer" worked three times | `offers/cart-coupon.ts:80` `chooseCoupon`; `checkout/totals.ts` `versionOf` lacks the coupon | "BLOCKER 1, T35" | As 1a, and the coupon becomes part of `version` |
| 2 R | **Critical** | Pay with a once-only coupon, leave the window open, take the coupon off in another tab, use it in a second cart, pay both: two discounts instead of one | `offers/cart-coupon.ts` `removeCoupon`; `offers/facts.ts` `IS_USE` | "CRITICAL 2, T35" | Count the coupon of every payment that can still arrive (from its snapshot) |
| 3 R | Major | A payment that *starts* two days after the order was closed still makes an order, at the old price | `checkout/confirm-payment.ts` `decide` | "MAJOR 3, decision 9" | Send the money back, as decision 9 says ("No order is made"); ADR 0024 §3.4 says something else and is changed. On-time payments that we only learn of late stay orders. Not known: whether Razorpay takes payments that late |
| 4 R | Major, rare | A late payment has been accepted, the server stops before the pieces are set aside, and the customer taps Pay again within a minute: asked to pay a second time, or the order counts as cash and the courier collects again | `checkout/start-payment.ts:98`, `checkout/confirm-payment.ts` `reviveHold` | "MAJOR 4" (2 tests) | A hold with an accepted payment counts like `confirming`: finish it first |
| 5 R | Major | One guest without any proof can take all pieces with cash orders; they are blocked for up to 24 hours | `checkout/holds.ts` `checkOpenHolds` counts only open payments | "MAJOR 5" | A limit for unconfirmed cash orders per phone and per connection |
| 6 R | Major | Medusa's route `POST /admin/workflows-executions/:id/run` is open to every staff login. It cancelled a paid order past our own status: pieces free, no refund | `api/middlewares.ts:113` | "MAJOR 6, N13" | Close it |
| 7 R | Major (rule 10) | If the database refuses an order, the log has the customer's name, house number and street | `checkout/start-payment.ts:183` and 13 more places with `scrubText(String(error))` | "MAJOR 7, rule 10" | Write the kind of error, never the database's text with its values |
| 8 A | Major | A guest taps Pay, sees a typing mistake in the email, corrects it, taps Pay again and pays: the confirmation still goes to the **wrong address** | `checkout/buyer.ts` `placesHash` covers the addresses only, so `checkout/attempts.ts` `openAttempt` takes the old attempt again | "a mistyped email that is corrected …" | A new attempt when email or customer differ |
| 9 A | Major | The same when a guest logs in between two taps: the order isn't in the account | as 8 | "a guest who logs in between two taps …" | as 8 |
| 10 R | Minor | The minute job can free the pieces of a payment that is accepted in that very moment. Then it may count as "sold out" and go back | `checkout/expire-holds.ts:101` | "MINOR: the minute job …" | Ask for "no accepted payment" in the same step |
| 11 R | Minor | A quantity of 0.01 is saved as 0, and the customer's own cart then answers with an error | `checkout/totals.ts`, Medusa's route for lines | tried by hand (A too) | Only whole numbers |
| 12 R | Minor | The check "many orders with one phone" keeps the number of the first tap on Pay. Tapping once with another number hides the real one | `checkout/signals.ts:53` | read (A too) | Save the last one |
| 13 R | Minor | Three open payments with somebody else's phone number **or email** keep that person from paying online for up to 15 minutes | `checkout/holds.ts:88` | tried by hand (A too) | Count phone and email only together with the connection or the account |
| 14 R | Minor | A counter sale relies on the Redis lock alone. With the lock switched off, the last piece was sold and promised in 1 of 40 tries | `checkout/counter-sale.ts:55` | experiment of the reviewer | The database checks as well |
| 15 A | Minor (before launch) | If Cloudflare's site key is missing in a build of the shop, the login page crashes and nobody can log in. The build doesn't refuse. Your computer and GitHub have a test key by default | storefront: `check-env-variables.js`, `modules/account/components/human-check` | tried by hand | The build refuses, as it does without the shop's own key |

**Only read, not tried:** the search for payments of an old hold asks about its 5 newest attempts only (`checkout/expire-holds.ts:46`) · a refund made by hand in Razorpay's dashboard in the
second between "accepted" and "in the books" may leave that order unfinished with alerts · jobs that finish cancellations and refund messages take the oldest first, so many hopeless ones could
keep newer ones waiting · Razorpay's settings "customer pays the fee" and "Offers" must stay **off**: we accept only exactly the amount of the order, everything else becomes a point for the owner.

## What was tried and held
| Test | Result |
|---|---|
| Random test, `phase6-mixed.spec.ts`: 14 carts want 3 scarce pieces; pay, pay twice, late messages, changes of cart and address, cancel, confirm, counter sales, time passing; half of the runs also stop the work at random places | 28 different runs, 2 tests each, 60 to 80 rounds: at the end every payment, refund, order, piece, invoice number and message was right. Four faults put into copies of the code on purpose were all noticed |
| The running shop as its own process, 84 customers, staff at the counter, **12 hard stops (`kill -9`)**, 11 payments without any message | 50 payments: 39 by message, 3 by the minute job, 8 by the 15-minute check. Each has one order; nobody was told twice; stock, reservations and invoice numbers right. Razorpay was imitated |
| Test page in a real browser: last piece in two browsers, price changed while the page is open, the three switches, cash above ₹5,000, a fourth open payment | All as expected |
| Directed cases that hold (13): product hidden or deleted during payment; line removed or cart emptied; owner counts fewer pieces than promised; odd prices with coupon, wrap and saving; online payment while cash is tapped; cancel against pack; confirm against the 24 hours; last piece wanted from four sides; second payment for a cancelled order; the same cart again after "sold out" | `phase6-edges.spec.ts` |
| By the reviewer: 12 refund requests at once never exceed what was paid; 5 cancellations and "packed" at once; closed routes in odd spellings; signature, ownership, SQL | In its report; summarised here |

## Why the older tests didn't notice
None tapped Pay in the same moment as a change of quantity or coupon; none changed a coupon while a payment was open; none corrected the email between two taps; none ran Medusa's
workflow route; none read the log after a database error; none limited cash orders.
Also: the browser tests of the test page use one email, so a second run within 15 minutes meets the limit for open payments.

## Not looked at
Razorpay's real window and a real message from it · the reviewer didn't read `src/settings`, `src/api/admin/product-codes`, all of `src/messaging/queue.ts`, `offers/coupons.ts`, `offers/apology.ts` and
the admin pages · load (Phase 14).
