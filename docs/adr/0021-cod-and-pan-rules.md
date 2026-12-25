# ADR 0021: Cash on delivery, PAN and orders to check by hand

Date: 23 Dec 2026 · Status: accepted, CA to confirm point 6 (Q16) · Task 5.4
PRD: CO-07, CO-16, AD-17, PD-09, §12, §20, §21, T13; decision 10; builds on ADRs 0015, 0017, 0018 and 0020

## Context
COD has limits of our own (₹5,000, pincodes, refused parcels) and one by law (no cash of ₹2 lakh or more). Above ₹2 lakh
the shop needs the buyer's PAN. Some orders should be looked at before packing.

## Decision
1. **One pure function,** `evaluateCheckoutRules` in `src/checkout/rules.ts`; `facts.ts` collects what it needs from the
   database. `GET /store/carts/:id/checkout-rules` shows the result. Placing a cash order must call `checkCart` again (Phase 6).
2. **The COD limit is compared with pieces + delivery, without the COD fee,** so "up to ₹5,000" means what the customer sees
   before choosing cash. For the legal limit the fee counts, because the courier collects it. That limit is in the code: a
   wrong setting can't lift it.
3. **The reason is always a sentence for the customer,** with one exception: somebody who is blocked reads only that COD isn't
   available for this order. Anybody can type another person's phone number.
4. **Blocks and refusals** are kept by account and by keyed hash of the phone number. Staff see `98******10`. A lifted block
   stays in the list. Refusals (`recordRefusal`) are filled by Shiprocket in Phase 9; one order counts once.
5. **PAN:** `tax_identity`, one row per cart, encrypted with `DATA_ENCRYPTION_KEY` (AES-256-GCM, tied to the cart). It has its
   own key, so that a changed `COOKIE_SECRET` never costs a PAN (what that change does cost: `docs/secret-keys.md`). Everybody sees `AB*******F`. Only asked for and accepted above
   ₹2 lakh. Payment can't start without it. We check how it is written (also the fourth letter, the kind of holder), not whether it exists.
6. **No PAN:** the customer states so, and the order is held until staff have completed Form 97 with them. **The form itself
   isn't built:** the official text couldn't be opened from here, and news reports say it must be filed electronically.
7. **Order checks** give reasons: from ₹10,000; first cash order above ₹3,000; third order in 24 hours from one phone,
   address or connection; blocked pincode (also when only tried, for a day); no PAN. The shop's API never tells customers.
   Holding the order and the alert come with the order status in Phase 6.
8. **How long:** hashes for the checks 2 days; a PAN without an order 7 days; a PAN with an order as long as its invoice
   (Phase 8). "Delete my data" removes everything here except the PAN of an order.

## Alternatives
- Medusa payment provider rules for COD: they know nothing about refusals or pincodes, and give no reason.
- Counting connections in Medusa's order table: Medusa doesn't store the address of the visitor.

## Consequences
- Mobile networks in India share internet addresses, so "many orders from one connection" can hold innocent orders. It never
  refuses anybody. The number is in Shop settings.
- Changing `DATA_ENCRYPTION_KEY` needs a script that encrypts everything again. Losing it loses the PANs (`docs/secret-keys.md`).
- Until the checkout is designed (Phase 13) the shop's pages have no field for the PAN, so orders above ₹2 lakh can't be paid.
