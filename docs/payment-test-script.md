# Trying out payments yourself: 10 scenarios

For the owner. About 45 minutes. No real money moves: everything runs in Razorpay's **test mode**, on your own computer.
The page for it is a bare tool, not the design of the shop. It doesn't exist in the real shop (`docs/adr/0031-payment-test-page.md`).

## Before you start (once)
1. Get the newest version, start the shop, and check the key:
```bash
pnpm dev:up
```
```bash
pnpm razorpay:check
```
2. Admin, http://localhost:9000/app → **Shop settings**:
   - **Order checks** → "Check when one phone, address or network orders this often in 24 hours": **100**. Otherwise your own test orders are kept back after the third one.
   - **Online payment** → "Stock is held during payment (minutes)": leave it at 15 for now. Scenarios 7 and 8 change it.
3. No products in the list? Import the dummy ones (`apps/backend` and its admin page Import catalogue).
4. Open http://localhost:8000/dev/checkout-harness and, in a second tab, the test inbox for emails: http://localhost:8025.

You don't need to log in or enter a code: the page buys as a guest.

**How each scenario starts:** choose a piece → **Make a new test cart** → look at the total → choose Online or Cash on delivery → **Pay**.
Part 4 of the page shows what the shop has written down. It refreshes by itself every 4 seconds.

**To pay in the test window**

| | Use |
|---|---|
| Card that works | `4100 2800 0000 1007`, any later date, any CVV. If a test bank page opens, choose Success. If it asks for a code: `754081` |
| Card that fails | `4100 2800 0000 0009` (Razorpay: "authentication failed"), or choose Failure on the test bank page |
| UPI that works / fails | `success@razorpay` / `failure@razorpay` |

"Messages from Razorpay (webhooks)" stays at "None" on your computer. That is known: Razorpay sends nothing to our tunnel. The shop must manage without it, and this is what you test.

## The scenarios

| Nr. | Do this | You should see |
|---|---|---|
| 1 | **Paying works.** Online, card that works | Status "confirmed", order number SJ… · Hold: converted · Order: paid · Money book: one line with the exact amount · an email in the test inbox · the customer's order page opens |
| 2 | **UPI works.** New cart, online, `success@razorpay` | The same as 1. If the window says "invalid UPI ID", write that down: it happened once on a payment link, and we don't know why |
| 3 | **Paying fails, then works.** New cart, online, card that fails. Then pay in the same window with the card that works | First "failed" with the reason, no order, no money in the money book. Then exactly **one** order |
| 4 | **Closing the window.** New cart, online, close the window. Tap **Pay** again and pay | "window was closed"; Hold stays "active". The second time the same Razorpay order (`order_…`) under "Ways to pay", then one order |
| 5 | **Two tabs.** New cart, then open the page in a second tab. Tap **Pay** in both, so that both windows are open. Pay in the first, then in the second | **One** order. Either Razorpay refuses the second payment (good), or it takes it: then "Payments" shows a second line "duplicate", and "Money to send back" has one line |
| 6 | **The browser disappears.** New cart, online, card that works, and close the whole browser tab in the moment the payment goes through | Nothing for a while. Within about 15 minutes the shop finds the payment by itself: the email arrives, and in admin → Orders there is one new order. Don't want to wait? `pnpm razorpay:reconcile` |
| 7 | **Too late, but the piece is still there.** Shop settings → hold **2** minutes. New cart, tick "Leave the window open…", **Pay**, wait 4 minutes until the hold is "expired", then pay | One order all the same: the piece was free, so the shop took it again |
| 8 | **Too late, and the piece is gone.** As 7, but while you wait set the stock of this piece to 0 in admin → Inventory. Then pay | Status "money_back", no order · "Money to send back": one line `paid_but_sold` · an email with an apology and a coupon. Afterwards put the stock and the 15 minutes back |
| 9 | **Cash on delivery.** New cart, Cash on delivery, **Pay**. Then **Cancel order** on the page, twice | First "cod_placed" and an email "We have received your order". Then "cancelled", and the piece is back in stock ("reserved" one lower) |
| 10 | **A paid order is cancelled.** As 1, then **Cancel order** twice | Order: cancelled · "Money to send back": one line `order_cancelled` with the full amount |

**About the money to send back:** until Task 7.2 the shop only writes down that money must go back, and warns you. You send it yourself in Razorpay's dashboard (runbook 4, step 3).

## When something looks different
Take a picture of the whole page (part 3 and 4 say what happened, without names or phone numbers) and send it to Claude with the number of the scenario.
Never send a key or a password.

Sources: [Razorpay's test cards](https://razorpay.com/docs/payments/payments/test-card-details). Only the card `…1007` and the code `754081` have been tried with our account so far.
