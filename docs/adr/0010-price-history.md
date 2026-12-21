# ADR 0010: Price history and the prior price

Date: 22 Dec 2026 · Status: accepted · Task 3.4
PRD: §18, §20, §21, PD-04, OF-02, conflict C7

## Context
Next to a discount we show the lowest price of the 30 days before it. That needs a complete history, whatever changed
the price: admin, import, or a scheduled price list. Medusa has no hook for price lists and sends **no event** when a
scheduled list starts or ends.

## Decision
1. **Compare, don't listen.** `syncPriceHistory(variants)` reads the prices as they are now and writes only the
   difference with the open history rows. Any trigger may call it, any number of times. The triggers are: price and
   price-list events, the import, admin requests (to note who), a job every minute for scheduled sales, and a nightly
   check of everything. A missed event is repaired by the next one.
2. **Scheduled sales** get the planned start and end time in the history, not the minute the job ran.
3. **Our SQL reads the public price** (no customer group, quantity 1) at any moment, because Medusa's
   `calculatePrices` can only answer for now. An integration test checks that both give the same price for sales,
   override lists, dearer lists and future lists.
4. **Prior price** (owner, 21 Dec 2026): the lowest price in the 30 days before the current offer **began**. Normal
   price ₹2,499, sale ₹1,999 since 5 January: ₹2,499 is shown for the whole sale. An earlier sale inside those 30 days
   counts. `lowestPriceInPrevious30Days` is a pure function with its own tests.
5. **One price block** `{ price, mrp, discount_percent, prior_price_30d }` in every store answer. The last field is
   there whenever the price is below the MRP. The percentage is rounded down.
6. **Database rules:** one open row per size and type, no negative price, end not before start.
7. **MRP raised within 30 days before a sale:** a warning on the price list in admin. The owner decides.

## Alternatives
- Triggers on Medusa's `price` table: complete, but a change to a core table (rule 15), and blind to scheduled lists.
- Writing history only in our own workflows: every other way to change a price would be missed.

## Consequences
- The history starts on the day a product is first saved. For a new piece the prior price equals its own price.
- **The lawyer must confirm the wording** next to the prior price before launch.
- The `price` events are internal to Medusa and could be renamed in an upgrade; the nightly check would still repair
  the history, and `prices.spec.ts` would fail.
