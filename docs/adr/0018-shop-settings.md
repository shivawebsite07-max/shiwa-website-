# ADR 0018: Shop settings and emergency switches

Date: 23 Dec 2026 · Status: accepted · Task 5.1
PRD: AD-13, AD-22, GL-02, §21, CO-07, CO-16; CLAUDE.md rules 5, 8 and 13; defaults in `docs/decisions.md` Part 3

## Context
The owner changes fees, limits and switches without a new release. Task 4.2 already made a small settings module
(ADR 0014, point 9) where every change is a new row that can't be altered. The task also asks for a Redis cache.

## Decision
1. **One module, more groups.** `src/settings` defines the groups (switches, shipping, cod, payment, returns,
   order_checks, catalogue, storefront, login_codes) with limits and defaults. A group is saved as a whole.
2. **Deciding reads the database, showing may read the cache.** `getSetting` / `readSetting` always ask PostgreSQL (one
   lookup with an index). `cachedSettings` is only for `GET /store/settings`. So a stale cache can never allow an order.
3. **Cache:** Medusa's Caching Module on Redis, called directly. That works without its beta flag, which only turns on
   automatic caching of queries. No new package. Saving drops the entry at once; a reader who stored an old copy at the
   same moment notices and drops it. If Redis fails, answers come from the database; a failed clearing heals in 60 s.
4. **Change history:** each row now also has the value before (`previous`), who and when. Rows can't be changed or deleted.
5. **Nobody overwrites a colleague:** saving names the version that was shown. If someone saved in between, it is refused.
   Otherwise an old open page could switch COD back on.
6. **The law is in the code, not in the settings:** COD always below ₹2,00,000; the PAN amount is a constant; the e-way
   bill reminder can come earlier than ₹50,000, not later. Rules between two values are checked too (for example C10).
7. **COD's switch exists once** (in `switches`). The task listed it twice; two values could disagree.
   `otp_daily_cap` stays in `login_codes`, where email and WhatsApp have their own numbers.
8. **Switches on the server:** starting a payment is refused (503 with a plain message) while checkout is paused or online
   payment is off. A payment already made is not stopped: it must still become an order.
9. **Cashfree can't be chosen** before it is built (Task 16.4).
10. **Owner only:** `src/api/_guards/owner-only.ts` stands in front of these routes. It lets every staff login through
    until roles exist (TODO Phase 11).

## Alternatives
- One row per single value: rules between two values and "save the form" would need several rows at once.
- Caching for decisions too: saves about a millisecond, but a paused checkout could stay open for some requests.

## Consequences
- One more small query for each listing page.
- The announcement bar is free text. It does not follow the free-shipping amount or the COD switch; the page says so.
- The policy pages contain the same numbers as text; the page reminds the owner to change both.
- Complete since the Phase 5 gate: `decisions.test.ts` compares the settings with `docs/decisions.md` Part 3, so a new line there
  fails the tests until it has a setting, or a written reason why it can't have one.
