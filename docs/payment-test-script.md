# Trying out payments yourself: 16 scenarios

For the owner. About 75 minutes: 45 for 1 to 10 (done on 26 Dec 2026, all right: `docs/reviews/phase-6-gate.md`) and 30 for 11 to 16. No real money moves: everything runs in Razorpay's **test mode**, on your own computer.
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
All test carts have the same buyer. After three payments that you started and didn't finish, the shop says "You have already started other payments": wait 15 minutes, or open "Test
address and phone" and change **both** the email (for example `second.buyer@example.com`) and the mobile number (9000000002).
The same helps against "Some of your cash on delivery orders aren't confirmed yet", which comes after three cash orders that you neither confirmed nor cancelled.

**How each scenario starts:** choose a piece → **Make a new test cart** → look at the total → choose Online or Cash on delivery → **Pay**.
Part 4 of the page shows what the shop has written down. It refreshes by itself every 4 seconds.
As long as nobody has paid, "Order" shows `pending_payment` and no time under `placed_at`: that isn't an order yet, only its preparation.
Each message to the customer comes twice into the test inbox: the email, and "WhatsApp test: …", which shows what WhatsApp would send.

**Which piece, and the amount** (dummy products, normal shop settings). Take a new piece for each scenario: a piece that an earlier order has reserved can't be set to 0 in number 8.

| Nr. | Piece | To pay |
|---|---|---|
| 1 and 10 | SJ-RG-9018 | ₹478 |
| 2 | SJ-RG-9020 | ₹428 |
| 3 | SJ-CH-9010 | ₹628 |
| 4 | SJ-CH-9011 | ₹578 |
| 5 | SJ-BG-9009 | ₹728 |
| 6 | SJ-MS-9014 | ₹728 |
| 7 | SJ-ER-9015 | ₹928 |
| 8 | SJ-ER-9017 | ₹949 |
| 9 | SJ-PD-9012 | ₹1,027 (with the COD fee) |

**UPI:** since 28 Feb 2026 nobody can type in a UPI ID any more (a rule of NPCI). On a computer Razorpay shows a QR code instead, and QR codes only work with real money. Don't scan it.
UPI is tried with a few real rupees before the launch (Task 14.4).

Razorpay's window must show the same amount, and no "convenience fee" or "fees breakup". If it does, the customer pays Razorpay's fee: that must be off (`docs/owner-setup.md`, step 6).

**To pay in the test window**

| | Use |
|---|---|
| Card that works | `4100 2800 0000 1007`, any later date, any CVV. If a test bank page opens, choose Success. If it asks for a code: `754081` (any 4 to 10 digits work) |
| Card that fails | `4100 2800 0000 0009` (Razorpay: "authentication failed"), and choose Failure on the test bank page. If it asks for a code: 3 digits, such as `123` |
| Netbanking | Any bank, then **Success** or **Failure** on the test bank page |
| UPI | Can't be tried with test money any more: see above |

"Messages from Razorpay (webhooks)" stays at "None" on your computer. That is known: Razorpay sends nothing to our tunnel. The shop must manage without it, and this is what you test.

## The scenarios

| Nr. | Do this | You should see |
|---|---|---|
| 1 | **Paying works.** Online, card that works | Status "confirmed", order number SJ… · Hold: converted · Order: paid · Money book: one line with the exact amount · an email in the test inbox · the customer's order page opens |
| 2 | **A second way to pay works.** New cart, online, Netbanking, any bank, Success | The same as 1, with `netbanking` as the method under "Payments at Razorpay" |
| 3 | **Paying fails, then works.** New cart, online, card that fails. Then pay in the same window with the card that works | First "failed" with the reason, no order, no money in the money book. Then exactly **one** order |
| 4 | **Closing the window.** New cart, online, close the window. Tap **Pay** again and pay | "window was closed"; Hold stays "active". The second time the same Razorpay order (`order_…`) under "Ways to pay", then one order |
| 5 | **Two tabs.** New cart, then open the page in a second tab. Tap **Pay** in both, so that both windows are open. Pay in the first, then in the second | **One** order. Either Razorpay refuses the second payment (good, and what it did on 26 Dec 2026), or it takes it: then "Payments" shows a second line "duplicate", and "Money to send back" has one line |
| 6 | **The browser disappears.** New cart, online, card that works, and close the whole browser tab in the moment the payment goes through | Nothing for a while. Within about 20 minutes the shop finds the payment by itself: the email arrives, and in admin → Orders there is one new order. Faster: `pnpm razorpay:reconcile`, but not before 5 minutes have passed, because it leaves younger payments alone |
| 7 | **Too late, but the piece is still there.** Shop settings → hold **2** minutes. New cart, tick "Leave the window open…", **Pay**, wait 4 minutes until the hold is "expired", then pay | One order all the same: the piece was free, so the shop took it again |
| 8 | **Too late, and the piece is gone.** As 7, with a piece that you haven't used yet. When the hold is "expired": admin → Inventory → the piece → Locations → ⋯ → Edit → "In stock" **0** → Save. Then pay | Status "money_back", no order · "Money to send back": one line `paid_but_sold` · an email with an apology and a coupon. Afterwards put the stock and the 15 minutes back |
| 9 | **Cash on delivery.** New cart, Cash on delivery, **Pay**. Then **Cancel order** on the page, twice | First "cod_placed" and an email "We have received your order". Then "cancelled", and the piece is back in stock ("reserved" one lower) |
| 10 | **A paid order is cancelled.** As 1, then **Cancel order** twice | Order: cancelled · "Money to send back": one line `order_cancelled` with the full amount |

### Six more: what the shop must refuse
Claude has done these on this page with an imitated Razorpay (25 Dec 2026); you do them with the real window.

| Nr. | Do this | You should see |
|---|---|---|
| 11 | **The last piece.** Admin → Inventory: set a piece to 1 more than "Reserved". Open the page in a normal window and in a private window (Ctrl+Shift+N). Make a cart with this piece in both. Tap **Pay** in the first, then in the second | The first gets the window. The second: "Refused (sold_out): … has just sold out … Nothing was charged." |
| 12 | **The price changes.** Make a cart and leave the page open. In admin, change the price of this piece. Go back and tap **Pay** without reloading | "Refused (total_changed)", then the new total and "The price of … changed from … to …". No window opens |
| 13 | **The three switches.** Make a cart. Shop settings → switch **Online payment** off, tap **Pay**. Then the same with **Cash on delivery** and with **Checkout is open** | Each time "Refused" with the reason, although the page was open before. Switch everything on again |
| 14 | **Too much for cash.** A cart worth more than ₹5,000 (choose a quantity of 10), Cash on delivery | "Cash on delivery is available up to ₹5,000. Please pay online." and Pay is refused |
| 15 | **Too many open payments.** Four new carts, one after the other: Online, **Pay**, close the window | The fourth: "Refused (too_many_open)". After 15 minutes it works again |
| 16 | **An order to check.** Shop settings → Order checks → "orders this often": **2**. Pay one more order | Order: "on_hold" instead of "paid", because you have ordered today already. Set it back to 100 |

**About the money to send back:** until Task 7.2 the shop only writes down that money must go back, and warns you. You send it yourself in Razorpay's dashboard (runbook 4, step 3).

## When something looks different
Take a picture of the whole page (part 3 and 4 say what happened, without names or phone numbers) and send it to Claude with the number of the scenario.
Never send a key or a password.

Sources: [Razorpay's test cards](https://razorpay.com/docs/payments/payments/test-card-details), [the end of typed UPI IDs](https://razorpay.com/docs/announcements/upi-collect-migration/standard-integration), read on 25 Dec 2026. Tried with our account (26 Dec 2026): both cards, netbanking, and the code `754081`.
