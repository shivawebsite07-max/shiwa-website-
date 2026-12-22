# ADR 0016: Addresses and pincodes

Date: 22 Dec 2026 · Status: accepted · Task 4.4
PRD: CO-03, CO-04, PD-09, §18 (an order keeps its own copy of the address), §19; CLAUDE.md rules 2 and 8

## Context
Medusa saves any address: every field may be empty and the state is free text. The GST split (Phase 5) depends on the
state, and couriers need a real pincode. India Post publishes all pincodes on data.gov.in as one row per post office.

## Decision
1. **Our own copy of India Post's list** (`pincode_office`, module `pincodes`), loaded by `pnpm pincodes:import` and
   replaced as a whole in one transaction. The file stays out of Git; a sample of 10 pincodes is for development and tests
   and is refused on staging and production. Steps, source and licence: `docs/pincode-list.md`.
2. **State from the pincode, always.** Whatever is sent as state or country is replaced. Some pincodes cross a border:
   the state, and in it the district, with the most delivering offices counts.
3. **City is a suggestion.** The list has no city, so the district is filled in ("New Delhi" for all of Delhi) and the
   customer may change it.
4. **GST state codes** are a table in code (`src/lib/gst-states.ts`). An unknown state name stops the import.
5. **One set of rules** (`packages/shared/src/address.ts`, copied to the backend) for browser and server, with one plain
   sentence per field. The answer also has them per field (`fields`).
6. **Checked before Medusa's own routes** for saved addresses and cart addresses (`checkSavedAddress`,
   `checkCartAddresses`). A change needs the whole address, so city, state and pincode always fit together.
7. **Where things are kept:** address_1 = house or flat, address_2 = area or street, province = state name; landmark and
   GST state code in the address's `metadata`, which Medusa copies to the order. The last name is optional.
8. **`GET /store/pincode/:pin`** answers null for `deliverable` (Phase 9), `cod_allowed` and `same_day_eligible`
   (Phase 5): not known, rather than a guess. Cached for a minute, because those answers will depend on settings.

## Alternatives
- A pincode service on the internet: it could be down or change, and it would see where our customers live.
- Own columns for landmark and state code: that means changing Medusa's core tables (rule 15).
- Reading the state from the pincode's first digits: wrong for several states.

## Consequences
- Without a loaded list, saving an address fails with a server error that reaches the owner's error reports.
- Addresses typed by staff in the Medusa admin are not checked. Orders are placed by customers; revisit in Phase 11.
- A cart can still be completed without any address through the API. Checkout in Phase 6 must require one.
- The CA confirms the GST state codes with the tax rules (Q13). They were compared with published guides, not with the
  government's own page, which could not be opened from here.
