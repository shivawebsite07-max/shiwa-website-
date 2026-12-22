# ADR 0011: Search on PostgreSQL behind a SearchProvider

Date: 22 Dec 2026 · Status: accepted · Task 3.6
PRD: §7, SR-01 to SR-06, T01, T02

## Decision
1. **PostgreSQL only**: full-text search and the `pg_trgm` extension (part of the official image). No extra server for
   some hundred products.
2. **Order of work:** (a) a product code opens the product; (b) full-text search where each word is widened with its
   synonyms; the name counts most, then category and style, then other facts; (c) only if nothing was found, similar
   spelling. All words must match. Pieces that can be bought come first.
3. **Synonyms** are a table the owner edits in admin (“Search words”). The seed adds 15 groups and never overwrites
   the owner's changes.
4. **What is typed is never SQL**: it is split into plain letters and digits (12 words at most) and always bound.
5. **Search log** without personal data: the cleaned words, the number of results, the opened product, and a hash with
   a salt that changes daily and is only in memory. Anything that looks like a phone number, email or web address isn't
   stored. Kept 1 year. “Popular” needs 3 different visitors, so one person can't put a word on the site.
6. **Limits per visitor**: 120 suggestions and 60 searches a minute (many phones in India share one address). Behind
   Cloudflare the real address comes from the header in `TRUSTED_IP_HEADER`.
7. **`SearchProvider`** (`src/catalogue/search-provider.ts`) has two methods, `search` and `suggest`. Meilisearch can
   replace the Postgres class without touching routes or storefront.

## Alternatives
- Meilisearch now: better typing tolerance, but one more server to run, back up and pay memory for.
- Medusa's search module from the starter (`POST /store/search`): left as it is; it knows no codes or synonyms.

## Consequences
- After a synonym is changed, the search is rebuilt in the background; it takes seconds.
- Measured with 2,000 products: suggest p95 49 ms (target 150 ms), search 51 ms.
- The rate limit is per process. With a second server it must move to Redis.
