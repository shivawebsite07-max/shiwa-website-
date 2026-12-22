# ADR 0008: Listings from our own index and route

Date: 22 Dec 2026 · Status: accepted · Tasks 3.2 and 3.5
PRD: §13 (filters and sorting), PL-01 to PL-07, PD-08, §10 (cache), §19 (speed)

## Context
A listing filters on our fields, Medusa's categories, live stock, the current sale price and the prior price, and must
count every filter value. Medusa's `/store/products` can't filter on linked modules, sort by price or count facets.

## Decision
1. **`GET /store/catalog/products`**, our own route, instead of extending `/store/products`. Medusa's route stays
   untouched, so its cart and admin parts keep working after an upgrade.
2. **Index tables** `catalogue_product` and `catalogue_variant`: one flat row per product and per size, rebuilt from
   Medusa's data by `src/catalogue/indexer.ts`. Rebuilding is safe at any time and in any order (one lock per product).
   Subscribers rebuild after product, price, price-list and category events; a nightly job rebuilds everything.
3. **Stock is never copied.** The query joins Medusa's `inventory_level` live: stocked − reserved at the location of
   the sales channel, minus the bestseller buffer (C4). The buffer never hides the last piece.
   Badge text: “Only 2 left” is the real count; “Only 2 left online” when one more is kept for the shop counter.
4. **Two SQL statements for any page size** (cards, facets) plus one for category names. Values are always bound.
5. **Collections are rules, not lists**: occasions, styles, price bands, New arrivals (30 days), Sale (only pieces in a
   running price list). *Bestsellers* is curated: the owner ticks a piece; the order is by units sold in 90 days.
   A rule can't be forgotten or go stale; a hand-made list can.
6. **Cache:** visitors who aren't signed in get `s-maxage=60, stale-while-revalidate=300` and a `Cache-Tag`. After a
   change the event `catalogue.revalidate { tags }` is sent. Phase 13 adds the subscriber that calls the storefront's
   `revalidateTag`; until then the 60 seconds do the work. Tags: `catalogue`, `product-<id>`.
7. **Top rated** sorts like Bestselling until reviews exist (RV-02). No invented ratings.

## Alternatives
- Medusa's Index Module: experimental in 2.25, and it has no facet counts.
- A materialized view: can only be rebuilt whole, and would freeze the stock.

## Consequences
- Prices in the index can lag by the seconds the event queue needs. Cart and checkout always read Medusa (rule 2).
- Measured with 2,000 products and 6,000 sizes over HTTP on the build machine: p95 65 ms (target 300 ms). The test
  `catalogue-speed.spec.ts` guards it.
- The cart doesn't know the bestseller buffer yet; Phase 5 (cart) and Phase 6 (reservations) must apply it.
