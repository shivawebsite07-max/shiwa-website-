# ADR 0024: Checkout, stock hold and confirmation of an order

Date: 24 Dec 2026 · Status: **accepted** by the owner (2.1 and 3.4 changed by ADR 0032). The owner chose to go on without the independent review of the design; the review after the phase covers it. No code exists yet · Task 6.1
PRD: §9 (10 steps), §10 (all), §15 Flow C and D, CO-10, CO-11, CO-15, OP-04, OP-05, AD-17, AD-21, AD-22, T07, T09–T12, T14, T29–T33,
T39, T41, T42; builds on ADRs 0003, 0008, 0013, 0021, 0022, 0023. The Prompt Book calls this file `010-…`; that number was taken.

## In short, for the owner
- When a customer taps **Pay**, the pieces are set aside for 15 minutes. From that moment they belong to that customer's future order,
  so nobody else can buy them while the customer pays.
- An order counts only when **Razorpay itself** tells our server that the money has arrived. What the browser says is never enough.
- If the server stops at any point, a check every minute and another every 15 minutes finish the work or give the money back.
- We don't use Medusa's ready-made way to finish an order. We tried it: after a crash it made **two orders**, and after a database error of
  a moment it **refunded a customer who had paid**. We use Medusa's building blocks, in our own order.
- Your three answers are at the end.

## What we found in Medusa 2.25.1
Read in the source of the pinned version and tried out on a temporary local Postgres 16 and Redis (production: 17 and 7.4). The trial
code is thrown away; section 8 turns each finding into a permanent test.

| # | Tried | Result |
|---|---|---|
| E1 | `completeCartWorkflow` stops after making the order, before linking it to the cart; then it runs again | **2 orders**, 2 pieces reserved for one cart |
| E2 | `completeCartWorkflow`, one database error after the money was captured | It called the provider's `cancelPayment` **and** `refundPayment` for the full amount; no order |
| E3 | 50 reservations of the last piece at once, only Medusa's inventory service, with `CHECK (reserved <= stocked)` | **9 succeeded**. The CHECK saw nothing, because Medusa writes `reserved_quantity` as a fixed number (read, add, write) |
| E4 | 50 pieces in stock, 50 reservations at once | All succeed, but `reserved_quantity` says 5 instead of 50 |
| E5 | The same 50 for the last piece, inside Medusa's Redis lock | 1 succeeds, 49 "not enough stock", 1.9 s in all |
| E6 | Without the lock, with our guard on `reservation_item` (section 2.4) | Exactly 1 of 1 and 20 of 20 succeed. The counter still drifts, so lock **and** guard are needed |
| E7 | Shipping the last piece with that CHECK | **Refused by the database**: Medusa lowers the stock first and removes the reservation afterwards. With our guard it works |
| E8 | Redis lock on two pieces in one call, 4 callers, 30 rounds | 69 of 120 calls time out, **also when all use the same order**; 50 keys stayed locked after a failure (for up to 60 s). One key after the other, sorted: 0 failures |
| E9 | Order and order line made with ids that we chose before | Works; the same id a second time is refused. Reservation first, order later, then shipping: works, total right to the paisa |
| E10 | Payment tables with our own amount; authorised 3 times at once; one refund key sent 5 times at once | 1 payment, 1 capture; 1 call to the provider |
| E11 | Made-to-order piece (backorder) reserved and shipped with stock 0 | Reserved 3 > stock 0, afterwards stock **−3** |

More from the source:
- `completeCartWorkflow` checks and reserves stock only **after** the order row exists, never compares the paid amount with the total (its own
  comment says so), and its reservations have no end time. With our hold in place it would find the last piece "taken", by our own customer.
- Reservations are always created with an absolute level update, under a Redis lock that callers must take themselves.
- `POST /hooks/payment/:provider` puts the message in a queue **before** any signature check, saves nothing, knows no event id, and then runs
  `processPaymentWorkflow`, which captures or authorises **and completes the cart**.
- When the cart's total changes, `refreshPaymentCollectionForCartWorkflow` deletes the payment sessions of the cart. A new session for the
  same collection deletes the older one. So a second tab removes the trace of the first tab's payment.
- Each Medusa module has its own database transaction. Officially, one transaction can't span order, stock and payment.
- A workflow undoes its steps only when a step **fails** (documentation). We found nothing that undoes or resumes it when the **process dies**.

## Decision in brief
1. Our own `startPayment()` and `confirmOrderFromPayment()`, built from Medusa's **module services**. `completeCartWorkflow` isn't used. The routes
   `/store/carts/:id/complete`, `/store/payment-collections…` and `/hooks/payment/*` are closed (404).
2. The id of the order and of its lines are chosen **when the customer taps Pay**. The reservation carries the id of the future order
   line from the first second. Nothing has to be converted later, so there is no gap.
3. What is sold and paid is a **snapshot**, not the cart. What another tab does to the cart afterwards doesn't matter.
4. Confirming only goes **forward**: every step can be repeated, nothing is undone. Only one place asks for a refund, for three named reasons.
5. Redis lock for order, Postgres guard for certainty.
6. No BullMQ of our own: Medusa's Redis queue and scheduler, with **our tables as the real list of work** (section 4.4).

---

## 1 · Data and diagrams

### 1.1 Tables (all ours)
| Table | One row is | Main rules in the database |
|---|---|---|
| `checkout_hold` | the pieces set aside for one future order: `cart_id`, `order_id` (chosen in advance), `revives_hold_id` (3.4), `status`, `expires_at`, `released_at`, `announced_at` | one open hold per cart (partial unique index); `order_id` unique |
| `checkout_hold_line` | variant, stock item, place, quantity, `order_line_id` (chosen in advance), backorder yes/no | `order_line_id` unique; quantity > 0 |
| `checkout_attempt` | one way to pay for a hold: method, amount in paise, `version`, **snapshot** (every amount, GST per line, coupon, gift wrap and card, delivery option, promised date, address), Medusa session id, Razorpay order id, `open` / `superseded` / `accepted` | one `open` and one `accepted` attempt per hold; `(provider, gateway_order_id)` unique; snapshot and amount can't be changed (trigger) |
| `gateway_payment` | one payment at Razorpay: payment id, attempt, amount, status, `outcome` (`accepted`, `duplicate`, `sold_out`, `mismatch`, `unknown`) | `(provider, payment_id)` unique; **one `accepted` payment per order** (partial unique index): the PRD's database rule |
| `payment_event` | one webhook (section 4) | `(provider, event_id)` unique |
| `order_ops`, `order_ops_history` | our order status and each change (section 5) | trigger refuses a move that isn't in the list; history can't be changed or deleted |
| `checkout_exception` | something the owner should know: type, references, state, how it was solved | one open row per type and reference |
| `reconciliation_run` | one run of the check: checked, fixed, mismatches | |

Hold status: `opening → active → confirming → converted`, or `active → expired → active` (again, on retry) `→ closed`.
Personal data: the snapshot has the address and the gift text, **never the PAN** (that stays encrypted in `tax_identity`). They are emptied 7 days after a hold closes; for an order they stay with the
order and follow its rules. `erase.ts`, `export.ts` and `retention.ts` learn these tables in the same task that creates them (T25).

### 1.2 Prepaid, everything goes well
```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Our server
  participant DB as Postgres
  participant R as Razorpay
  C->>S: Pay (cart, method, version of the total seen)
  S->>S: computeCheckoutTotals, switches, address, checkCart
  S->>DB: hold the coupon, save hold + attempt (snapshot)
  S->>DB: reserve all pieces, or none (lock + guard)
  S->>R: create order for exactly this amount
  S-->>C: Razorpay order id, time left
  C->>R: pays
  R->>S: webhook payment.captured
  S->>DB: save the event
  S-->>R: 200
  S->>R: fetch the payment
  S->>DB: confirm: Medusa order, payment, then status Paid
  C->>S: client callback (ids + signature)
  S-->>C: order SJ10482 confirmed
```

### 1.3 Customer closes the browser (T11)
```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Our server
  participant R as Razorpay
  C->>R: pays, then closes the browser
  Note over C,S: no client callback
  R->>S: webhook payment.captured
  S->>S: confirmOrderFromPayment(webhook)
  S-->>C: email / WhatsApp with the order
  Note over S,R: webhook lost too? The minute job asks Razorpay before it frees the pieces, and the 15-minute check looks at all payments
```

### 1.4 Payment fails, then another method (T10)
```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Our server
  participant R as Razorpay
  C->>R: UPI fails
  R->>S: webhook payment.failed (noted, nothing else changes)
  alt again online, same total
    C->>S: Retry
    S-->>C: same hold, same Razorpay order
    C->>R: pays by card
  else another total or method (for example cash)
    C->>S: Change method
    S->>S: new total without the online saving, customer sees it
    S->>S: same hold and pieces, old attempt superseded, new attempt
  end
  S->>S: one order, one payment
```

### 1.5 Two tabs pay twice (T30)
```mermaid
sequenceDiagram
  participant A as Tab A
  participant B as Tab B
  participant S as Our server
  participant R as Razorpay
  A->>S: Pay
  S-->>A: hold 1, Razorpay order X
  B->>S: Pay
  alt same total
    S-->>B: also hold 1 and order X
    Note over R: Razorpay accepts one successful payment per order
  else the total changed in tab B
    S-->>B: hold 1, attempt 2, order Y (X is superseded)
    A->>R: pays X
    B->>R: pays Y
    R->>S: X captured
    S->>S: first payment wins: order from the snapshot of X
    R->>S: Y captured
    S->>S: order has its payment: outcome duplicate
    S->>R: refund Y in full (Phase 7, until then alert)
    S-->>B: message about the refund
  end
```

### 1.6 Payment arrives after the hold ended (T32)
```mermaid
sequenceDiagram
  participant J as Minute job
  participant S as Our server
  participant DB as Postgres
  participant R as Razorpay
  J->>R: any payment for this order?
  R-->>J: no
  J->>DB: hold expired, pieces free
  R->>S: payment.captured (late)
  S->>DB: reserve the same pieces again (lock + guard)
  alt still there
    S->>S: confirm as usual: customer notices nothing
  else sold
    S->>DB: outcome sold_out, exception, request for a full refund
    S->>S: giveApologyCoupon and message, no order
  end
```

### 1.7 Webhook before or after the client callback
```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Our server
  participant R as Razorpay
  par in any order, or at the same moment
    R->>S: webhook payment.captured
  and
    C->>S: callback (order id, payment id, signature)
  end
  S->>S: both call confirmOrderFromPayment and a lock lets one work
  S->>S: the second finds "already confirmed" and changes nothing
  S-->>C: the same order for both
  Note over C,S: payment only "authorized" yet? The page says "we are checking your payment" and asks again
```

### 1.8 The process dies (T31)
```mermaid
sequenceDiagram
  participant S as Our server
  participant DB as Postgres
  participant J as Minute job / webhook retry / 15-minute check
  S->>DB: step n done
  Note over S: process dies
  J->>DB: which holds are "confirming" and not finished?
  J->>S: confirmOrderFromPayment again
  S->>DB: steps 1..n: already there, skipped
  S->>DB: steps n+1..: done now
```
Each single point is in section 7.

### 1.9 Cash on delivery (T14, T41)
```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Our server
  participant DB as Postgres
  C->>S: Place order (cash, version of the total seen)
  S->>S: same checks as Pay, checkCart again, note signals
  S->>DB: hold + attempt (cash), reserve all pieces or none
  S->>DB: Medusa order with the chosen ids
  S->>DB: status COD placed, coupon used (one transaction)
  S-->>C: order SJ10483, "please confirm on WhatsApp"
  alt customer or staff confirms
    S->>DB: COD confirmed
  else Cancel, or no answer in 24 h
    S->>DB: Cancelled, pieces free
  end
```

---

## 2 · Hold

### 2.1 `startPayment(cartId, method)`, step by step
| Step | What happens |
|---|---|
| S1 | Checks: `checkout_paused`, method switched on (**also a hidden one**, AD-22), address present, owner of the cart, `x-total-version`. Signals noted, for cash too (AD-17) |
| S2 | `computeCheckoutTotals()`. If its `version` isn't the one the customer saw: 409 with the new total. **The result of this same call becomes the snapshot** |
| S3 | `holdCoupon()`, for online and cash |
| S4 | One transaction: `checkout_hold` (`opening`), lines with chosen ids, `checkout_attempt` with the snapshot, `order_ops` with *Pending payment* |
| S5 | Under the stock locks: check what may be sold (with the bestseller buffer, ADR 0008), then `createReservationItems` for all lines in one call: all or nothing. Then the hold is `active` |
| S6 | Payment collection and session in Medusa with **our** amount, not linked to the cart. The provider creates the Razorpay order: amount in paise, `INR`, receipt = attempt id with `unique_receipt: true` (asking again gives the **same** order), notes `{cart_id, hold_id, env}` |
| S7 | Save the Razorpay order id, answer the browser |

- **First look back, then sell:** `startPayment` begins with the holds of this cart. One that is `confirming`, or `converted` but not cleaned up yet
  (a stop between C6 and C7), is finished first, and the customer gets **that** order. Otherwise a second tap on "Place order" would find the same pieces
  still in the cart and make a second cash order, or take a second payment.
- Sold out in S5: the hold closes, the coupon is released, the customer hears **which** piece, before paying (T07).
- Tapping Pay again gives the same hold. Same version: same Razorpay order. Other amount, method or address: new attempt on the same hold. Other
  pieces: a new hold takes over inside the **same** lock, so the customer never loses a piece to somebody else by changing the cart.
- The 15 minutes count from the first tap. Trying again doesn't make them longer; after the end, Retry checks the stock again and starts anew.
  Razorpay's window gets the time that is left (`timeout`, in seconds). That is a help, not a guarantee: a phone that pauses the browser can keep the window open longer (Razorpay's documentation), so late payments (3.4) will happen.
- Limit against people who only block stock: 3 open holds per customer or phone, 10 per internet connection (many phones share one in India).

### 2.2 The second tab (ADR 0023, risk: high): closed
The customer pays the snapshot. Its `version` equals the one on the page, so it is what the customer saw. A change in another tab, one millisecond
later or during the payment, changes the cart but not the snapshot, the Razorpay order or the order. **To do in 6.4:** `version` doesn't cover the
delivery address yet; it must.
After the purchase the cart is **always** closed; pieces that were added in between move to a new cart. **One cart, one order, for good:** the coupon,
the PAN, the gift wrap and the order checks each have one row per cart and find their order through it (ADRs 0021, 0022, 0023).

### 2.3 Locks
- Key: `Modules.LOCKING.execute()` on each inventory item id, **one key per call, nested, in sorted order** (E8 shows why not all in one
  call). We wait 4 seconds, less than Medusa's 5, so that we give way if Medusa's own steps hold the other key.
- Outer lock: `checkout:<cart id>`, used by `startPayment` and by confirming. Always in this order: checkout, then stock, then rows in the database.
- Inside our lock we call the module service, never a Medusa workflow or step that takes the same key: it would wait for itself.
- Time ran out: the answer is "please try again", never "sold out".
- Redis is down: nobody can start to pay. Webhooks are still saved, because that needs only Postgres.

### 2.4 Guard in the database: not the CHECK, a trigger
**Can we add `CHECK (reserved_quantity <= stocked_quantity)` safely? No.**
1. It would stop us from **shipping the last piece** (E7). Most of our stock is one piece.
2. It doesn't stop double selling (E3), because Medusa's counter itself is wrong when two write at once.
3. Backorders aren't off for every piece: made-to-order pieces are backorders and always break it (E11).
4. A CHECK can't be postponed to the end of a transaction in Postgres, and Medusa uses several transactions anyway.

Instead a trigger on `reservation_item` counts the **real reservations**, not the counter:
```sql
-- after insert, or update of quantity, location_id, allow_backorder, deleted_at; only live rows without backorder
select stocked_quantity from inventory_level where item and location match for update;  -- others wait here
if not found then raise exception 'no stock row';                       -- otherwise "> null" would let everything pass
if sum(quantity of live reservations without backorder) > stocked_quantity then raise exception 'sold out';
```
This is the PRD's "one atomic step": it waits for the row and refuses the second buyer, whoever writes and even without Redis (E6). A second rule,
`CHECK (stocked_quantity >= 0)`, keeps stock from going below zero.

| Risk | Answer |
|---|---|
| It sits on a Medusa table (rule 15) | The owner agreed (24 Dec 2026). It adds no column and changes no value |
| An update of Medusa changes these tables | The migration fails loudly; the tests of section 8 run on every update |
| Order of migrations | Seen: Medusa's `inventory` runs before all our modules. A test builds an empty database |
| The owner sets the stock lower than what is promised | Allowed (tried: new holds are then refused). The 15-minute check reports "promised more than in stock" |
| Made-to-order pieces end at −3 (E11) | Packing first books the finished piece in (+n), then ships. Task 9.2; until then nothing ships |
| The counter `reserved_quantity` drifts | It shouldn't, inside the lock. The 15-minute check compares it with the real sum, corrects it under the lock and alerts |

### 2.5 From hold to order without a gap
The reservation has `line_item_id` = the future order line from the start. Medusa's shipping looks for exactly this id. When the order is made, the
reservation **is** the order's reservation. Not one statement touches the stock when an order is confirmed.
"Sold" therefore means: reserved for an order. The number of pieces in the shop (`stocked_quantity`) goes down when the parcel is packed, as the piece
leaves the shelf. What the website offers is right all the time.

### 2.6 Ending a hold (`expireHolds`, every minute)
1. Find `active` holds past their time (and `opening` ones older than a minute), `for update skip locked`, so two workers never take the same one.
2. Online: ask Razorpay for the payments of the open attempts (3 seconds at most). *Captured*: confirm instead. *Authorized*: wait, at most 5 minutes
   more. Nothing, or no answer: go on.
3. Mark it `expired`. Then, under the stock locks and only if it is **still** `expired`: delete the reservations by line id, set `released_at`,
   `releaseCoupon()`. Twice does no harm (tried).

A payment that arrives in between takes the same locks: it finds its reservations still there, or reserves again.

### 2.7 Routes: who may call them, what they accept
Each goes into `access.ts` (ADR 0015) in the task that builds it, otherwise it answers 404. Zod for every input, unknown fields refused.

| Route (names final in the task) | Who | Input |
|---|---|---|
| `POST /store/carts/:id/pay` | owner of the cart | method, `x-total-version`. **No amounts:** an amount in the body is refused and noted (T33) |
| `POST /store/carts/:id/payment-callback` | owner of the cart | payment id, Razorpay order id, signature. The Razorpay order must belong to a hold of **this** cart, otherwise 404 and noted (T34) |
| `GET /store/carts/:id/payment-status` | owner of the cart | says only: open, checking, confirmed with order number, sold out. Details need the login or the order pass |
| `POST /hooks/razorpay` | whoever has the right signature | reads only the fields of 4.2. Unknown fields are **allowed** here, an exception to our rule: Razorpay may add some, and refusing would lose paid orders |
| `POST /admin/counter-sales` | staff login | piece, quantity (whole, above 0), a key per tap, so a double tap sells once |

Pay and callback have a limit per cart and connection. The webhook has none, because Razorpay sends in bursts after a fault. The reminder's link carries a sealed
key with an end time (`src/lib/seal.ts`), never the cart id: for guests that id **is** the key.

### 2.8 Counter sale (AD-21, T42)
`POST /admin/counter-sales` takes the same stock lock, checks *stock − reserved*, then lowers the stock with `adjustInventory`. A piece that somebody is paying
for right now is refused: "being paid for online until 14:35". The bestseller buffer doesn't apply at the counter. Aim: under 300 ms.

---

## 3 · Confirm: `confirmOrderFromPayment(provider, providerPaymentId, source)`
`source`: `webhook`, `client_callback` or `reconciliation`. All do the same; it is only noted.

### 3.1 Before it is called
- Webhook: signature over the raw body is right. Client callback: `HMAC-SHA256(order id + "|" + payment id, key secret)` is right, with the order id from **our**
  table, compared in constant time.
- **Then every source fetches the payment from Razorpay.** Nothing from the webhook body or the browser is used except the payment id.

### 3.2 Checks
| Check | If not |
|---|---|
| Status `captured` | `authorized`/`created`: "not yet", try later. `failed`: note it, nothing else: Razorpay can still turn it into `authorized` for 3 days. `refunded`: note it, no order |
| Razorpay order id belongs to one of our attempts | `unknown`: exception and alert; money isn't touched |
| Amount and currency equal the attempt, and no part has been sent back | `mismatch`: no order, exception and alert; a person decides |
| The order has no accepted payment yet | Same payment: answer "done". Another one: `duplicate`, refund (T30) |
| The hold didn't become a **cash** order meanwhile (customer changed the method, then the first UPI payment came through after all) | `duplicate`, refund. The cash order stays as it is |
| Hold is `active` (even if a few seconds over time) | `expired`: reserve again (3.4). `closed`: 3.4 |

Switches (checkout paused, online payment off) and ended coupons or prices are **not** checked: whoever has paid gets the order.

### 3.3 Steps
| Step | What | Transaction | Why twice does no harm |
|---|---|---|---|
| C1 | Fetch the payment | none | reads only |
| C2 | Lock the hold row, decide, save `gateway_payment` with its outcome, hold → `confirming` | **1, ours** | unique payment id; one accepted payment per order |
| C3 | Only if the hold had ended: reserve again. **Only the guard's or Medusa's clear "not enough stock" means sold**; a lock that took too long or a database error means "try again later". Sold: one transaction of ours turns the outcome from `accepted` to `sold_out`, closes the hold and writes the refund request | 2, Medusa inventory (sold: ours) | existing reservations with these line ids are kept |
| C4 | Create the Medusa order from the snapshot with the chosen ids; its total must equal the snapshot | 3, Medusa order | the id exists: skip |
| C5 | Payment and capture in Medusa (`authorizePaymentSession`), links order–payment and order–cart, order transaction | 4, Medusa payment, links, order | one payment per session; links and transaction are looked up first |
| C6 | **The order counts from here:** hold → `converted`, status *Pending payment → Paid* with history, and at once *→ On hold* if there is a risk reason (AD-17), coupon used, ledger row, invoice number, snapshot kept | **5, ours, all or nothing** | only from `confirming` |
| C7 | Messages, `order.confirmed`, alert for an order on hold, cart closed (later pieces to a new cart); then `announced_at` | none | each message has a unique key (ADR 0013) |

Everything runs under the lock `checkout:<cart id>`.

**The PRD wants one transaction** for "reservation becomes a sale" and "order is created". Medusa's modules don't offer that. We keep the promise
differently: the piece is already tied to this order since Pay (no step can fail there), and everything that makes the order *count* is in C6. Between C4 and C6 an order row
exists that says *Pending payment*; lists, tracking, messages and invoices show only orders whose status says so. The invoice number is taken in C6,
the last step that can fail, so its series has no gaps. **The review after the phase looks at this point first.**

**No undoing.** Medusa workflows undo earlier steps when one fails. After a payment that is wrong (E2). So this is a plain function with steps that
can be repeated. Our provider's `cancelPayment` and `deletePayment` never move money. A refund is asked for in one place only, for `duplicate` and `sold_out`, and for the
cancellation of a paid order (OP-04).

### 3.4 When the hold has ended
- `expired` (15–60 minutes): reserve the same pieces again under the lock. There: continue with C4. The price and the coupon stay as paid,
  also when somebody else has used the last coupon since: C6 records the use above the limit and never refuses.
- `closed` (order closed after 60 minutes): *Closed* is final in the PRD. So a new hold with a new order id is made from the same snapshot, then the same way. It
  is made in the transaction of C2 and remembers the old hold (`revives_hold_id`, unique), so doing it twice gives one. This
  happens when we learned late of a payment that was on time, and in the rare case that a payment started after the 15 minutes (2.1, weak `timeout`).
- **Time limit at Razorpay (the owner's answer 3):** it counts from the start of the *payment*, not from Pay. So we send `automatic_expiry_period` 45 **and**
  `manual_expiry_period` 45: 15 minutes to start + 45 = the 60 minutes after which the order closes. Without the second value Razorpay would keep
  the customer's money for 5 days (its default, 7200 minutes) before sending it back.
- Sold: outcome `sold_out`, request for a full refund with the key `late-<payment id>` (Razorpay allows only letters, digits, `-` and `_`), `giveApologyCoupon()`, message, exception (T32). No order.
- The cart already has an order: `duplicate`.
- The cart has a newer hold that isn't paid yet: money that has arrived goes first. Inside one lock the newer hold closes and its pieces go to the paid
  one. If the newer one is paid as well after all, that payment is a `duplicate`.

Until Phase 7 the refund request is a row plus an alert, and the owner refunds in Razorpay's dashboard.

---

## 4 · Event log
### 4.1 Own route `POST /hooks/razorpay`
Medusa's own route is not used (see above). Ours keeps the raw body (`bodyParser: { preserveRawBody: true }`) and passes the tunnel gate.

### 4.2 `payment_event`
`provider`, `event_id` (unique together), `type`, `payload_hash` (SHA-256 of the raw body), `payment_id`, `gateway_order_id`, `refund_id`, `amount_paise`, `event_created_at`,
`received_at`, `processed_at`, `result`, `attempts`, `next_try_at`, `last_error`.
**The body itself isn't kept:** it has the customer's email, phone and UPI address. We don't need it, because we fetch the truth from Razorpay.

### 4.3 Save first, answer fast, work later
1. Signature missing or wrong: 400, a masked security note, nothing saved (or strangers could fill the table).
2. Insert; if `(provider, event_id)` exists: 200, stop (T29). Same id with another hash: alert.
3. Nudge the queue (at most half a second; if Redis is down, never mind), then 200. Razorpay wants an answer within 5 seconds; our aim is under 1.
4. The worker takes the row and does the work: `payment.captured` and `order.paid` → confirm; `payment.authorized` and `payment.failed` → note;
   `refund.*` → Phase 7; `payment.dispute.*` → alert; unknown → saved, `ignored`.
5. The order of events doesn't matter: every event only says "look at this payment", and we look at how it is **now** (T39).

**Event id:** header `x-razorpay-event-id`, "unique per event" and the same for automatic retries and replays (verified in Razorpay's documentation). Only "Retry webhook" in their test simulator makes a new id. **Missing:** `sha256:` + hash of the raw body, so an identical message is still
known. If a repeat slips through with another id, `confirmOrderFromPayment` finds the order done.

### 4.4 Queue: Medusa's, not BullMQ of our own
The table is the list of work. Medusa's Redis queue only makes it quick; the minute job takes every row that is still open. Up to 8 tries, after 1, 2, 4, 8, 15, 30, 60 and 120
minutes. After the last one it appears in the list of failed jobs with an alert. A second queue system would add a package and a second place to look, but no safety: a queue in Redis can
lose its content, the table can't. This matters: Razorpay never sends an event again that we have answered with 200. Messages work this way already (ADR 0013). Medusa's scheduler starts each run in one worker only, but two runs may overlap (its documentation). So every job takes rows with `for update skip locked`.

---

## 5 · Order status
`OrderOpsService.transition(orderId, to, {actor, reason})` is the only way to change a status. The list of moves is in one place in the code; a trigger in the database has the same list, and a test compares both.

| From (PRD §10) | To | Started by |
|---|---|---|
| Pending payment | Paid | C6 |
| | Closed | minute job, 60 minutes |
| COD placed | COD confirmed | WhatsApp button (10.2), staff |
| | Cancelled | customer, staff, 24-hour job |
| Paid, COD confirmed | Packed | packing screen |
| | On hold | risk reasons (AD-17), staff |
| | Cancelled | customer before packing (OP-04), staff; refund if paid |
| Packed | Shipped | courier's pickup scan |
| Shipped | Out for delivery, Delivery failed, RTO | courier |
| Delivery failed | Shipped, RTO | customer's choice, courier |
| RTO | RTO received | packing team |
| Delivered | Return requested | customer |
| | Closed | job, after the return window |
| Return requested | Return approved, Return rejected | staff |
| Return approved | Received | reverse pickup |
| Received | QC passed, QC failed | QC screen |
| QC passed | Refunded, Exchanged, Store credit | refund engine |

**The PRD's list has holes:** nothing leads to *Delivered*, and nothing leads out of *Out for delivery*, *On hold*, *QC failed* or *Return rejected*. The owner agreed to add
these (24 Dec 2026): *Out for delivery → Delivered, Delivery failed* (courier) · *On hold → Paid or COD confirmed (where it came from), Cancelled* (staff) ·
*Return rejected → Closed* (staff) · *QC failed → Closed* (staff, piece sent back).

An event that doesn't fit is noted and ignored, never forced. If the courier skips a scan (*Shipped*, then *Delivered*), the service writes the moves in between, marked "scan missing".
A cash order with a risk reason keeps the reason and goes *On hold* once it is *COD confirmed*, because the PRD has no move from *COD placed*.

### Medusa's own statuses
They follow ours and never lead. Customers, messages and lists read ours.

| Ours | Medusa order | Payment | Fulfilment |
|---|---|---|---|
| Pending payment, Closed (unpaid) | no order | session `pending` | none |
| COD placed, COD confirmed | `pending` | `not_paid` | `not_fulfilled` |
| Paid, On hold | `pending` | `captured` (`not_paid` for cash) | `not_fulfilled` |
| Packed | `pending` | same | `fulfilled` |
| Shipped, Out for delivery, Delivery failed, RTO | `pending` | same | `shipped` |
| Delivered | `pending` | `captured` (cash: once it is handed over) | `delivered` |
| Closed (after delivery) | `completed` | same | `delivered` |
| Cancelled | `canceled` | `refunded` once the refund is done | `not_fulfilled` |
| Return … QC, Refunded, Store credit | `pending` or `completed` | `refunded` / `partially_refunded` | `delivered` |

Medusa's own admin buttons would go around all this: cancel order, capture, refund, fulfil, mark as shipped, edit order, draft orders, returns, claims, exchanges, reservations. Their
routes are closed for everyone, and our pages use `OrderOpsService`. Cancelling must not use `cancelOrderWorkflow`: it refunds by itself.

---

## 6 · Timers
One job, `checkout-timers`, runs every minute and asks the database what is due. Nothing depends on a timer that was set earlier, so after a stop it simply
catches up. All times are settings.

| When | What | Never twice because |
|---|---|---|
| each minute | finish holds that are `confirming` for over a minute; open `payment_event` rows; `converted` holds without `announced_at` | steps are repeatable |
| 15 min | end the hold (2.6) | status |
| 15 min | "complete your payment" with a link, **only if** all pieces can still be sold and there is no newer checkout or order. The link opens the checkout; stock and total are checked again | one message key per hold |
| 60 min | *Pending payment → Closed*, hold `closed` | status |
| 12 h | cash order not confirmed: on the call list, alert to the owner | `call_due_at` set once |
| 24 h | *COD placed → Cancelled* ("no answer"), pieces free, coupon released, message | status |

**Every 15 minutes** (`reconcile-payments`): all captured payments of the last 2 hours from Razorpay (100 per page at most, so page by page to the end), each through `confirmOrderFromPayment`; payments of our own attempts of the last 24 hours that
have no result; stock counter against real reservations; promised against stock. **Every night** the same for 7 days: Razorpay asks the banks for up to 3 days (one of its pages says 5), and the list goes by the time a payment was started. Each run writes `reconciliation_run`. What it had
to repair is reported to the owner, because the normal way should have done it.

---

## 7 · If the process dies right after this step
"Minute job" = `checkout-timers`, "15-minute check" = `reconcile-payments`.

| After | What is left | Who repairs it, how |
|---|---|---|
| S3 coupon held | coupon held | ends by itself after 15 minutes |
| S4 hold saved | hold `opening`, nothing reserved | minute job closes it; or Pay again uses it |
| S5 pieces reserved, hold still `opening` | pieces blocked | minute job frees them by line id after 1 minute |
| S5 hold `active` | hold without Razorpay order | Pay again uses it; else it ends at 15 minutes |
| S6 Razorpay order made, id not saved | an order at Razorpay that no browser knows | nobody can pay it; Pay again gets the same one back (unique receipt) |
| S7 before the answer arrives | everything ready | Pay again gives the same |
| Customer has paid, webhook not received | hold `active`, money at Razorpay | client callback; Razorpay's retries (24 h); minute job asks before freeing; 15-minute check |
| Event saved, 200 not sent | open event | Razorpay sends it again: known; minute job does the work |
| 200 sent, queue not nudged | open event | minute job |
| C1 | nothing new | as above (T31) |
| C2 | hold `confirming`, payment accepted | minute job, from C3. If the piece turns out to be sold: `sold_out` and refund (3.3) |
| C3 | pieces reserved again | minute job, finds them |
| C4 | Medusa order, status *Pending payment*, invisible | minute job, skips C4. **No second order: the id is taken** |
| C5, halfway | payment without link or transaction | minute job, looks up each part |
| C6 | order counts, customer not told | minute job, `announced_at` is empty |
| C7, halfway | some messages sent | minute job; message keys stop doubles |
| Outcome `duplicate` or `sold_out` saved, refund not asked | exception without request | written in the same transaction, so it can't happen; Phase 7 carries it out with a key |
| Cash: after hold, before C6 | hold `confirming` | minute job finishes the order: the customer did tap "Place order" |
| Expiry: `expired`, pieces not freed | `released_at` empty | minute job |
| Cancelled, pieces not freed | the same | minute job |
| 15-minute check, in the middle | run without an end | next run overlaps |
| Redis lost everything | locks and queue empty | tables have all the work; the guard protects the stock |
| Lock lost while working | two could work at once | guard, unique ids and row locks; `execute` reports the loss |

---

## 8 · Tests
| Promise (PRD §10) | Proven by | Built in |
|---|---|---|
| 1 No lost orders | T11, T29, T31, N4, N5 | 6.3, 6.5, 6.7 |
| 2 No double or wrong charge | T10, T30, T33, N3, N6, N7, N15, N16 | 6.2, 6.5, 6.6 |
| 3 Same piece never sold twice | T07, T32, T42, N1, N2, N8, N9 | 6.4, 6.6, 6.8 |
| 4 No leaked data | T34 for the new routes, T25 for the new tables, N10, N17 | 6.3–6.8 |
| 5 Quick recovery | T31, N5, N11 (T28 and T40 come later) | 6.5, 6.7 |
| Also | T09, T12, T14, T39, T41 | 6.3–6.8 |

New tests, all on real Postgres and Redis:
- **N1** The guard alone: 50 at once **without** Redis lock: exactly as many as there are pieces.
- **N2** 50 carts with two pieces in mixed order: no deadlock, no half hold, no key left locked.
- **N3** Second tab changes cart, price, coupon or address at every moment between Pay and confirmation: order = snapshot = amount paid.
- **N4** Webhook, callback and check at the same moment, 20 times: one order, one ledger row, one message.
- **N5** A stop after **every** row of section 7, then only the jobs run: right end state. One table of tests, so no row is forgotten.
- **N6** A technical error at every step after the capture, also a lock that takes too long in C3: the provider's refund is **never** called, and no payment becomes `sold_out`.
- **N7** Superseded attempt is paid, also both, also in the wrong order, also after the customer has ordered with cash.
- **N8** Hold ends in the same moment as the payment arrives, 50 rounds.
- **N9** The last piece can be packed and shipped with the guard in place; order lines with chosen ids work with Medusa's shipping. *Runs on every update of Medusa.*
- **N10** No body, phone, email or UPI address in `payment_event`, logs and alerts; wrong signature saves nothing.
- **N11** Redis is emptied in the middle: all paid orders arrive.
- **N12** The list of moves in code and database are the same; every pair, allowed or not.
- **N13** Closed routes answer 404: `complete`, `payment-collections`, `/hooks/payment/*`, Medusa's admin buttons.
- **N14** A new, empty database gets the guard; `reserved_quantity` drift is found and corrected.
- **N15** "Pay" and "Place order" tapped twice, also right after a stop between C6 and C7: one order, one payment.
- **N16** Money for a closed hold arrives twice, also while the customer has a newer hold open: one order, the rest `duplicate`.
- **N17** Foreign cart, foreign Razorpay order and an amount in the body: refused and noted, for every route of 2.7.

---

## Self-review (24 Dec 2026, at the end of Task 6.1)
Found while reading this design as a strict reviewer, and corrected in the text above: a second tap after a stop could make a second cash order (2.1) · a cart
that lives on would mix up coupon and PAN of two orders (2.2) · the guard let everything pass without a stock row (2.4) · routes, owners and input checks were
missing (2.7) · an online payment that comes through after a cash order (3.2) · a technical error in C3 could have counted as "sold" and
refunded a customer (3.3) · money for a closed hold, twice or next to a newer hold (3.4) · the refund key had a character that Razorpay refuses (3.4).

## The lines of `docs/later.md`
Task 6.1 itself: second tab (2.2), queue (4.4), status (5), reviewer (next step). **No open question from its part 2 is due for this task.** The points of 6.2 to 6.8:

| Point | Solved in |
|---|---|
| 6.2 Razorpay order for `grand_total_paise` | S6; the amount comes from the snapshot. Stripe and Adyen code in the shop goes in 6.2 |
| 6.3 `/hooks/razorpay`, address of the quick tunnel | 4.1; the address must still be pasted in after each start |
| 6.4 pieces, prices, coupon fixed · `holdCoupon()` moved, for cash too · `releaseCoupon()` | 2.1, 2.2, 2.6 |
| 6.4 bestseller buffer · hidden ways to pay · order without address | S5 · S1 · S1 |
| 6.5 never refuse a paid order | 3.2; replaces `holdCouponForOrder` |
| 6.5 save all amounts, GST, gift wrap, fee, date · pages show saved totals | snapshot (1.1) |
| 6.5 own status for tracking and "still open" · orders on hold | 5, C6 |
| 6.5 order number | stays `SJ` + Medusa's running number (C4). It can have gaps; the invoice number can't |
| 6.5 "Delete my data" and export | 1.1 |
| 6.6 late payment, apology coupon | 3.4 |
| 6.8 `checkCart()` again, signals, earlier cash orders, online-only coupon removed | S1; count from `order_ops`; the snapshot of a cash attempt has no such discount |
| 6.8 cash while online payment is off (T41) · WhatsApp buttons | S1 checks each method alone · `transition()` is the service they call |

## Alternatives
- **`completeCartWorkflow` with hooks, or wrapped:** E1, E2, and it can't see that the reserved piece is the customer's own. Its hooks can add checks, but can't replace the reservation or the refund.
- **Free the hold, then let Medusa reserve again:** a gap in which another buyer can take the piece.
- **Own SQL that raises `reserved_quantity`** (the PRD's statement word for word): writes to Medusa's tables behind its back, and Medusa's fixed numbers could overwrite it. Lock + service + guard gives
  the same promise.
- **Pieces set aside in our own table only:** listings, admin and shipping wouldn't know of them.
- **Capture by hand after checking the stock** (`capture: manual`): fewer refunds, but one more step that can fail between payment and order, and the customer's money hangs for days.
- **Razorpay's Node package:** we need five calls, and version 2.9.9 has no field for the refund key in its types. A small client of our own with time limits is less to keep up to date.
- **Medusa's `/hooks/payment/razorpay`:** see 4.1.

## Consequences
- We own the most important function of the shop. An update of Medusa can't change it unnoticed, but improvements there don't reach us either.
- Two things rest on behaviour that Medusa doesn't document: chosen ids for orders and lines, and the tables under the guard. N9 and N14 watch both.
- Four seconds is the longest wait for the last piece in a rush. 50 at once took 1.9 seconds here, on a computer without other work.
- Medusa's admin loses its order buttons before our own pages exist (Phase 11). Until then: our admin API.
- Phase 7 (refunds, ledger) and Phase 8 (invoice number) each fill one place that is ready: the refund request and C6.

## What we rely on
**Medusa, documentation** (read on 24 Dec 2026; the site describes 2.25.4, so where it matters we checked the source of our 2.25.1):
[reservations](https://docs.medusajs.com/resources/commerce-modules/inventory/reservations-lifecycle) ·
[inventory](https://docs.medusajs.com/resources/commerce-modules/inventory/concepts) and [its flows](https://docs.medusajs.com/resources/commerce-modules/inventory/inventory-in-flows) ·
[webhooks](https://docs.medusajs.com/resources/commerce-modules/payment/webhook-events) ·
[payment provider](https://docs.medusajs.com/resources/references/payment/provider) ·
[locking](https://docs.medusajs.com/resources/infrastructure-modules/locking), [Redis](https://docs.medusajs.com/resources/infrastructure-modules/locking/redis), [in workflows](https://docs.medusajs.com/learn/fundamentals/workflows/locks) ·
[undoing steps](https://docs.medusajs.com/learn/fundamentals/workflows/compensation-function) ·
[scheduled jobs](https://docs.medusajs.com/learn/fundamentals/scheduled-jobs) ·
[raw body](https://docs.medusajs.com/learn/fundamentals/api-routes/parse-body)

**Medusa 2.25.1, source** (read):

| Used | For | Source |
|---|---|---|
| `createReservationItems`, `deleteReservationItemsByLineItem`, `listReservationItems`, `adjustInventory` | hold, expiry, counter sale | [inventory-module.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/inventory/src/services/inventory-module.ts) |
| `reservation_item`, `inventory_level` | guard | [reservation-item.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/inventory/src/models/reservation-item.ts), [inventory-level.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/inventory/src/models/inventory-level.ts) |
| Locking `execute` | locks | [redis-lock.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/providers/locking-redis/src/services/redis-lock.ts) |
| `createPaymentCollections`, `createPaymentSession`, `authorizePaymentSession`, `refundPayment` (with `idempotency_key`) | payment rows | [payment-module.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/payment/src/services/payment-module.ts) |
| `initiatePayment`, `updatePayment`, `authorizePayment`, `capturePayment`, `refundPayment`, `cancelPayment`, `deletePayment`, `retrievePayment`, `getPaymentStatus`, `getWebhookActionAndData` (ours answers `not_supported`) | Razorpay provider | [abstract-payment-provider.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/utils/src/payment/abstract-payment-provider.ts) |
| `createOrders`, `addOrderTransactions`, `cancel` | order | [order-module-service.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/order/src/services/order-module-service.ts) |
| Links order–payment collection, order–cart | order | [order-payment-collection.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/link-modules/src/definitions/order-payment-collection.ts), [order-cart.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/link-modules/src/definitions/order-cart.ts) |
| `createOrderFulfillmentWorkflow` | packing (Phase 9) | [create-fulfillment.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/order/workflows/create-fulfillment.ts) |
| `preserveRawBody` | webhook | [bodyparser.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/framework/src/http/middlewares/bodyparser.ts) |
| Scheduled jobs | timers | [workflow-orchestrator-storage.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/modules/workflow-engine-redis/src/utils/workflow-orchestrator-storage.ts) |
| **Not used, and why:** `completeCartWorkflow` | E1, E2 | [complete-cart.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/cart/workflows/complete-cart.ts), [reserve-inventory.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/cart/steps/reserve-inventory.ts), [compensate-payment-if-needed.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/cart/steps/compensate-payment-if-needed.ts) |
| `/hooks/payment/:provider`, `processPaymentWorkflow` | 4.1 | [route.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/medusa/src/api/hooks/payment/%5Bprovider%5D/route.ts), [payment-webhook.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/medusa/src/subscribers/payment-webhook.ts), [process-payment.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/payment/workflows/process-payment.ts) |
| `cancelOrderWorkflow`, `refreshPaymentCollectionForCartWorkflow` | 5; findings | [cancel-order.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/order/workflows/cancel-order.ts), [refresh-payment-collection.ts](https://github.com/medusajs/medusa/blob/v2.25.1/packages/core/core-flows/src/cart/workflows/refresh-payment-collection.ts) |

**Razorpay** (Indian pages, read on 24 Dec 2026; field names also in the types of their package `razorpay` 2.9.9). Abroad the site shows other
countries' pages; add `.md` to an address to get the Indian one.

| Fact | Where |
|---|---|
| `x-razorpay-event-id` is unique per event, same for retries and replays; the order of events isn't guaranteed; signature over the raw body | [Validate and test](https://razorpay.com/docs/webhooks/validate-test.md) |
| Answer 2xx within 5 s; retries for 24 h, then the webhook is switched off, with an email | [Best practices](https://razorpay.com/docs/webhooks/best-practices.md) |
| Missed events of the last 7 days can be sent again from the dashboard, only those never answered with 2xx | [Replay](https://razorpay.com/docs/webhooks/replay-events.md) |
| `payment.failed` can be followed by `payment.captured` for the same payment | [Payment events](https://razorpay.com/docs/webhooks/payments.md) |
| Order: paise, receipt up to 40 characters and unique; any number of attempts, **never more than one successful payment**; another attempt that is authorised later is refunded by Razorpay | [Create](https://razorpay.com/docs/api/orders/create.md), [orders](https://razorpay.com/docs/payments/orders.md) |
| While a payment is `authorized`, no other can start on the same order | [Orders](https://razorpay.com/docs/payments/orders.md) |
| Which call after a timeout; `unique_receipt`; "one code path" for webhook and fetch; the browser's callback is only a hint | [Recover payment status](https://razorpay.com/docs/payments/payment-gateway/payment-status-recovery.md) |
| Banks are asked for 3 days; `failed` can become `authorized` | [Late authorisation](https://razorpay.com/docs/payments/payments/late-authorisation.md) |
| Capture by itself if authorised within a time (12 minutes to 3 days, **from the creation of the payment**); after that refunded, 5 to 7 working days | [Capture settings](https://razorpay.com/docs/payments/payments/capture-settings.md) |
| The same per order: `payment.capture`, `automatic_expiry_period`, `manual_expiry_period`, `refund_speed`. The manual period must be at least the automatic one, default 7200 minutes; only after it the money goes back | [Orders API](https://razorpay.com/docs/payments/payments/capture-settings/api.md) |
| Signature of the callback with the order id from **our** server; `timeout` and its weakness | [Integration steps](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps.md) |
| `GET /orders/:id/payments`, `GET /payments/:id`, `GET /payments` with `from`, `to`, `count`, `skip` | [Payments of an order](https://razorpay.com/docs/api/orders/fetch-payments.md), [all payments](https://razorpay.com/docs/api/payments/fetch-all-payments.md) |
| Refund: `X-Refund-Idempotency`, at least 10 characters (letters, digits, `-`, `_`), same body; 409 while in progress | [Create a refund](https://razorpay.com/docs/api/refunds/create-normal.md) |

### Not verified yet
| What | When and how |
|---|---|
| `x-razorpay-event-id` on **every** real message, also refunds and disputes (the documentation says so) | 2B.2; the owner's trial got no message through the tunnel (ADR 0026). The fallback of 4.3 covers it |
| `unique_receipt` (not in Razorpay's list of order fields) | **Tried in 6.2:** works, with two traps, see ADR 0025. Several calls at the same moment can make two orders, and another amount gets the old order back |
| 3 or 5 days for late confirmations: two of Razorpay's pages differ | the nightly check looks back 7 days |
| Whether our account settles directly: then Razorpay captures everything, whatever we set | **Seen 26 Dec 2026:** off in test mode (`docs/decisions.md` Part 0, item 10); once more in live mode, Task 2B.2. The design works either way (late money is then handled by 3.4 instead of going back by itself) |
| Whether `from`/`to` filter by the creation of a payment. We assume so | **Tried in 6.7:** yes, to the second (ADR 0029) |
| Ids of our choice for orders and lines: work (E9), but aren't in Medusa's types | N9; reviewer |
| What the Redis workflow engine does with a workflow whose process died: we read no resume, but didn't try it | not relied on |
| `CHECK (stocked_quantity >= 0)` in all of Medusa's flows; Postgres 17 and Redis 7.4 | 6.4, tests |
| Speed of the counter sale and of 50 at once on the real server | T40, 14 |

## Answered by the owner (24 Dec 2026)
All three as recommended; recorded in `docs/decisions.md`, Part 0, item 9.
1. **Safety lock on Medusa's stock tables: yes.** The trigger of 2.4 on `reservation_item` and `CHECK (stocked_quantity >= 0)` on `inventory_level`. No column is added, no value changed.
2. **Moves missing from the PRD's status list: yes.** Out for delivery → Delivered or Delivery failed · On hold → back to Paid / COD confirmed, or Cancelled · Return rejected → Closed · QC failed → Closed (the piece goes back to the customer, with the reason).
3. **Money that the bank confirms after the order has closed (about 60 minutes after Pay): Razorpay sends it back by itself, without an order** (setting: 3.4; 5 to 7 working days).

4. **Independent review of this design before the code: skipped by the owner.** Only its author has checked it (self-review above). The review after Phase 6 (Prompt Book C.5) must therefore read this file too, first 3.3 (no single transaction) and the chosen ids (E9).

**Next step:** Task 6.2.
