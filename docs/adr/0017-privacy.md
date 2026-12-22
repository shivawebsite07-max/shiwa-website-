# ADR 0017: Consent records, "Delete my data" and how long data is kept

Date: 22 Dec 2026 · Status: accepted · Task 4.5
PRD: AC-04, AC-05, GL-06, HM-11, CO-09, §18, §19, §20 (DPDP Act 2023, Rules 2025), T25; CLAUDE.md rules 4, 5, 7–10

## Context
The law asks for proof of every consent, withdrawal that is as easy as agreeing, a copy of the data, and deletion. Tax law
asks us to keep invoices. Medusa has none of this, and copies a customer's address into about ten tables.

## Decision
**Consent**
1. `consent_record` only grows; the newest row per purpose counts; nothing on record means no. The same choice twice adds
   nothing. Each row names the version of the privacy notice (`src/privacy/notice.ts`). Agreeing must name the notice that
   was shown; withdrawing needs nothing. Internet address and browser are saved as keyed hashes only.
2. **Marketing belongs to the customer** (`/store/customers/me/preferences`), **cookies to the browser** (`/store/consent`,
   with a random id the storefront keeps in a cookie), as the privacy policy says. The box at checkout has its own route
   (`/store/carts/:id/consent`), also for guests; an unticked box is not a withdrawal. The sign-up form (HM-11) uses the
   login code and then the preferences, so nobody can sign up somebody else.

**Deletion**
3. Confirmed with its own code by email or WhatsApp. Then: logged out everywhere, one row in `erasure_request`, and the work
   goes to the queue (3 tries; after that an owner alert, and the job `daily-retention` tries again every night). Each step
   looks for what is still there, so it can run twice or go on after a crash. No waiting period.
4. **"One person"** is the account plus guest purchases with the same email, because the login proved that email. A phone
   number that a guest typed proves nothing and isn't used.
5. **An open order stops it** (not cancelled, and a piece undelivered or on its way back). Checked when asking, when
   confirming, before the work, and once more before orders are touched.
6. **Deleted:** logins, saved addresses, carts, who got which message (also WhatsApp's message id, which holds the number),
   older consent rows. **Emptied:** customer, orders, delivery and parcel addresses, Medusa's list of order changes.
   **Kept:** order number, date, items, amounts, state and GST state code; per purpose the last agreement and its
   withdrawal, without hashes; the audit log (`privacy_event`: ids and counts only, never changed).
7. The database allows deleting consent rows only while that customer's request has the status `erasing` (trigger).
8. The address for the confirmation waits encrypted in the request and is removed once the message is in the queue.
9. Changes go through Medusa's modules. **One exception:** Medusa has no function to change a parcel's address, so that one
   table is changed with SQL. Medusa also *merges* JSON values; they are emptied first, then written.

**Keeping times:** one list (`src/privacy/retention.ts`), run every night, counts noted in the audit log.

| Data | Kept | Now |
|---|---|---|
| Log of messages | 1 year | works |
| Login codes / ended logins / searches | 2 / 30 / 90 days | works (own jobs, earlier tasks) |
| Server logs | 1 year | Phase 8 |
| Return photos and videos | 6 months after closing | Phase 8 |
| Bank details for COD refunds | until the refund is paid | Phases 7, 8 |
| Guests' abandoned carts | 90 days (Q8) | Phase 8 |
| Invoices | 72 months, CA to confirm | Phase 8 |

## Alternatives
- Deleting the customer and orders outright: breaks the accounts and refunds.
- A deletion that waits some days: nothing in the PRD asks for it, and the data would stay longer.
- A session setting that switches the trigger off: any code could set it; a row in the database can be checked later.

## Consequences
- The T25 test searches **every table** for the deleted person's name, email and phone, so a new table that keeps personal
  data fails the test until `src/privacy/erase.ts` handles it.
- **Phase 8:** the invoice needs its own copy of what tax law wants (name, address, state), because the order loses it.
  Deletion must then also wait until every delivered order has its invoice.
- Phases 5, 7 and 8 extend `openOrdersOf()` with our own order status, open refunds and return requests. Phase 6 keeps
  personal data out of payment records, or erases it. Order `metadata` is emptied: nothing that must stay belongs there.
- Medusa's log of finished checkouts still holds the address for up to 3 days after buying; it empties itself.
- Backups keep deleted people for up to 30 days, month-end copies 12 months (PRD §19). After restoring one, deletions made
  since that backup must be repeated: runbook in Phase 14.
- Messages sent to an email the customer replaced earlier are not found; they hold only a masked address and go after a year.
- Consent rows of anonymous browsers have no end date yet; decide in Phase 8.
