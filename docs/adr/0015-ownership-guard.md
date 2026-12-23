# ADR 0015: Who may open what (ownership guard and order pass)

Date: 22 Dec 2026 · Status: accepted · Task 4.3
PRD: §12 (Ownership), §10 promise 4, TR-01, T34; CLAUDE.md rule 7; owner's choices in `docs/decisions.md` Part 0, item 8

## Context
Medusa 2.25.1 treats an id as a key. We tried it on 22 Dec 2026: without a login, an order's id opens the order, a
cart's id opens any customer's cart, and the id of an address shows it and even changes it (`shipping_address` when
making or changing a cart). Order transfer shows the whole order to whoever asks for it, and in the returns route the
browser sets the price.

## Decision
1. **One table** (`src/api/_guards/access.ts`) names every `/store` route: open (with a reason), only after login,
   ids that must be yours, or closed. **A route that isn't listed answers 404 to everybody.**
2. **One check** (`src/api/_guards/ownership.ts`) runs before every `/store` route, also Medusa's own, after the login
   check of ADR 0014. It looks up every id in the address, the query and the body.
3. **Same answer** for "not yours" and "doesn't exist": 404 "Not found".
4. **Carts:** a customer's cart needs their login. A guest has no login, so the random cart id in their HttpOnly cookie
   is the key, until 30 minutes after buying.
5. **Order pass:** a guest opens one order with a signed pass for 30 minutes (a setting, ADR 0014; header `x-order-token`, in the storefront an
   HttpOnly cookie). They get it right after buying (`POST /store/carts/:id/order-access`) or after a tracking code.
   The signature uses its own key made from `COOKIE_SECRET`.
6. **Tracking (TR-01):** `POST /store/orders/track` needs order number and phone and shows only number, date and status.
   `/track/code` and `/track/verify` open the details. The code goes to the order's own email, or to its phone once
   WhatsApp login is on; never to an address that was typed. 10 requests a minute per address.
7. **Closed:** Medusa's order transfer (4 routes), returns (until Phase 8) and sign-up. The starter's transfer pages are
   removed.
8. **Log and alert:** every refused id is logged with the route, the kind and a hash of the visitor's network, never the
   id itself. 20 within an hour from one network send one owner alert. Old cart cookies don't count.
9. **Sweep test** (`ownership.spec.ts`): takes the route list from Medusa's router. It fails when a route is missing from
   the table, tries customer A's ids as customer B and as a visitor on each route, and looks for A's data in every
   answer of every route, open ones too.

## Alternatives
- A check inside each route: Medusa's own routes would stay open, and one forgotten check is a leak.
- Saving passes in the database: they could be taken back, but 30 minutes is short and a signature is simpler.

## Consequences
- Every new `/store` route needs a line in the table, and an `open` one with an id also a line in the test.
- One small database lookup per id. Attempts are counted in memory, which is right for one server (ADR 0002).
- A new kind of data (invoice, return, review) needs a new check in `ownership.ts`.
- After a Medusa update, the sweep test shows new routes. Fields that Medusa newly shows are covered by its leak check.
- Passes can't be taken back within their 30 minutes. Changing `COOKIE_SECRET` ends them all.
