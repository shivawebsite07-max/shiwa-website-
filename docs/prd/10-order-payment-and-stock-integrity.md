# Section 10 · Order, payment and stock integrity

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 20 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Most of the risk in an online store isn't in how it looks. It's in the payment, order, stock and refund logic, so most of the build and test effort goes here. These rules keep five promises to every customer, whatever the traffic.

| Promise | How we keep it | Proven by |
|---|---|---|
| 1 · No lost orders | The order is confirmed from Razorpay's signed webhook, not from the customer's browser. Every webhook is saved before it is processed. Every 15 minutes, a check compares the payments Razorpay captured with the orders in our database. | T11, T29, T31 |
| 2 · No double or wrong charges | Our server creates one Razorpay order per checkout, for an amount it calculated itself. A payment can be linked to only one order (a database rule). A second payment for the same checkout is refunded automatically. | T10, T30, T33 |
| 3 · The same piece is never sold twice | When payment starts, stock is reserved in one atomic database step that expires after 15 minutes. A background job releases expired reservations. Counter sales in the shop are entered in admin straight away. | T07, T32 |
| 4 · No leaked customer data | Every request checks that the order or address belongs to the customer asking. The admin panel sits behind a second lock. No card data on our servers. Logs hold no personal data (section 12). | T34, T37, T38 |
| 5 · Quick recovery | The database can be restored to any minute. Restores are practised and timed. Alerts go to phones, and runbooks are written (section 8, Appendix F). | T28, T40 |

### Stock reservations: how one piece can't be sold twice

When the customer taps Pay, the server reserves the items with a single statement. It succeeds only if enough unreserved stock is left:

```sql
UPDATE inventory_level
SET    reserved = reserved + 1
WHERE item_id = $1 AND (stock - reserved) >= 1
RETURNING id;             -- 0 rows returned = sold out: tell the customer before they pay
```

- Each reservation has an expiry 15 minutes after it's made. A background job releases expired reservations every minute.
- Once payment is confirmed, the reservation becomes a sale in the same transaction that creates the order.
- Either both happen or neither does.
- Medusa (section 7) has reservations built in. The developer still writes a test that fires 50 checkouts at one piece at the same moment and checks that exactly one succeeds (T07).
- Counter sales: the shop sells the same stock across the counter. Staff record each counter sale on the "Sold in store" screen (AD-21) as it happens. Bestsellers keep a buffer of one unit that isn't offered online (decision 18).

### Payment webhooks: eight rules

1. Verify the signature on the raw request body with the webhook secret. If it doesn't match, reject the request.
2. Save the event (provider, event ID, type, time) with a unique constraint on the event ID. If the same event arrives again, acknowledge it and ignore it. Gateways often send the same webhook more than once.
3. Reply "200 OK" within a second or two and do the actual work in a background job.
4. Make every handler idempotent: running it twice changes nothing the second time.
5. Events can arrive out of order. The order statuses below accept only valid moves and ignore stale events.

6. Before confirming an order, check that the amount and currency in the event match it.
7. Razorpay retries a webhook for some time if we don't answer, which covers short outages. The 15-minute reconciliation check is the real safety net.
8. Cloudflare's bot protection must not challenge the webhook paths. A WAF skip rule for /hooks/* lets them through, and the signature check protects them instead.

### Reconciliation: catching what slipped through

| Check | How often | What it catches | Automatic action |
|---|---|---|---|
| Razorpay captured payments vs orders | Every 15 min | "Money was taken but there's no order" | Create the order if the stock is still held; if not, refund and send a message. Alert the owner. |
| Payment arriving after the reservation expired | Every 15 min | The piece sold to someone else in the meantime | Full refund automatically, plus a WhatsApp apology and a coupon |
| More than one capture for one checkout | Every 15 min | Double payment from two tabs | Refund the extra payment and tell the customer |
| Shiprocket status vs order status | Hourly | Missed tracking webhooks | Update the status; alert if an order is stuck for more than 48 hours |
| Refunds started vs refunds processed | Hourly | Stuck or failed refunds | Retry; alert after 3 failures |
| COD remittances vs delivered COD orders | Daily | COD cash not yet paid to us | Add to a list for the owner to chase with Shiprocket |
| Ledger vs Razorpay settlement report | Daily | Fee or amount mismatches | Add to a mismatch list for the accountant |

### Order statuses with fixed moves

Each status can move only to the next statuses listed here, and the code enforces this. Nobody can pick any status they like from a dropdown. Every change records who made it, when, and why. Medusa's built-in order, payment and fulfilment statuses cover most of this. A small custom layer adds COD confirmation, holds, failed deliveries and quality checks.

| From | Can move to | Triggered by |
|---|---|---|
| Pending payment | Paid · Closed (unpaid after 60 minutes) | Verified webhook · timer |
| COD placed | COD confirmed · Cancelled | Customer's WhatsApp button or staff call · 24-hour timer |
| Paid / COD confirmed | Packed · On hold (review queue) · Cancelled (auto-refund if prepaid) | Packing screen · risk rules · customer or staff |
| Packed | Shipped | Courier pickup scan |
| Shipped | Out for delivery · Delivery failed · RTO | Courier events |
| Delivery failed (NDR) | Shipped (reattempt) · RTO | Customer's choice · courier |
| RTO | RTO received (restocked after a check) | Packing team |
| Delivered | Return requested · Closed (after the return window) | Customer · timer |
| Return requested | Approved · Rejected (with a reason) | Staff |
| Return approved | Received → QC passed or QC failed | Reverse pickup · QC screen (AD-20) |
| QC passed | Refunded · Exchanged · Store credit | Refund engine (section 11) |

### What can be cached, and what never is

- **Cached at Cloudflare and in Next.js**
  - Home, category, collection and product pages
  - Images, CSS, JavaScript and fonts
  - A page is refreshed within seconds when its price or stock changes (on-demand revalidation)
  - Price and stock are checked again live at add-to-cart and at checkout
- **Never cached**
  - Cart, checkout and payment
  - My account, order tracking and invoices
  - The admin panel and admin API
  - Any request that carries a login cookie
  - Webhook endpoints

### Background jobs

Slow or unreliable tasks never run while the customer waits. They go into a queue (BullMQ on Redis): emails, WhatsApp messages, invoice PDFs, Shiprocket calls, search-index updates, image processing, reconciliation, reservation expiry and review requests. Each job is idempotent and retries with growing delays. After the last failure it moves to a "failed jobs" list in admin and sends an alert.

### Database health

Money is stored in whole paise (integers), never as decimals, so rounding can't create or lose a rupee. The database itself enforces these rules: stock and reservations never go below zero, reservations never exceed stock, and refunds never exceed the amount paid. Foreign keys keep records linked. Index every column used to search, filter or join: order number, phone, status, created date and SKU. Avoid "N+1" queries by loading related data in one query. Review the slow-query log weekly. Add connection pooling (PgBouncer) once more than one app container talks to the database. Every database migration is reviewed and run on staging before production.

### Capacity and load tests

Load test with k6 on staging, sized like production. Launch target: 100 people on the site at once, with up to 10 orders a minute; this must pass cleanly. Then raise the load to 3–5× that to find the breaking point, so we know the headroom. Repeat before launch and 3 weeks before Dhanteras and Diwali, Akshaya Tritiya, Valentine's Day and the wedding-season sales. The traffic mix is 80% browsing and search, 15% add to cart, and 5% checkout through to a Razorpay test payment. Record the traffic level at which the server falls over.

> **When to spend on a bigger server**
>
> Launch on KVM 2 once it passes the 100-shopper test with under 1% errors and checkout responses under 1.5 seconds (95th percentile). Before a big sale, if the expected crowd is above the measured breaking point, upgrade to KVM 4: it's done in place in about 10 minutes. The later steps are in section 8.
