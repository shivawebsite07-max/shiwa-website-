# ADR 0003: Money representation and rounding

Date: 21 Dec 2026 · Status: **accepted** · Phase 1, Task 1.4
PRD: §12 (money correctness), §13 (GST, invoices), decisions on GST-inclusive prices. CLAUDE.md rule 1.
Code: `apps/backend/src/lib/money.ts`, tests `apps/backend/src/lib/__tests__/money.test.ts` (100% coverage, enforced).

## Context
Prices are shown GST-inclusive (jewellery 3%, placeholder until Task 5.2). Money mistakes cost real rupees and break
GST invoices. JavaScript's normal numbers are binary floating point (0.1 + 0.2 = 0.30000000000000004). Medusa 2.25
keeps its amounts as decimal **rupees** (`BigNumber`, with an exact text value in `raw.value`, checked in the
installed `@medusajs/utils` 2.25.1).

## Decision
1. **Our own amounts are whole paise**: plain integers in TypeScript (`Paise = number`, always a safe integer, so
   up to about ₹90 lakh crore) and `BIGINT` in Postgres. ₹1,249.99 is `124999`.
2. **Every conversion goes through `money.ts`**: `toPaise`, `fromPaise`, `fromMedusaAmount`, `toMedusaAmount`,
   `formatINR`, `gstFromInclusive`, `splitInclusive`. No other code divides or multiplies money by 100.
3. **No floating point**: text is parsed digit by digit; GST maths uses BigInt. Medusa amounts are read from their
   exact text (`raw.value`), not from the float `numeric`, unless no raw value exists.
4. **Fail loudly**: anything that is not a whole number of paise (₹1.005, `0.1 + 0.2`, "1,000", "1e3") throws
   `MoneyError`. Nothing is rounded silently except GST, by the rule below.
5. **GST rounding rule** (at line level):
   `tax = round(price × rate ÷ (100 + rate))` to the nearest paisa, **exact halves rounded away from zero**
   ("round half up" for positive amounts). Taxable value = price − tax, so taxable + tax always equals the price.
   Rates are percentages with at most 2 decimals (3, 5, 0.25), worked as hundredths of a percent.
   Negative amounts (credit notes, refunds) give exactly the negative of the positive result, so a full credit note
   mirrors its invoice line.
   Example: ₹1,000 at 3% → 1,00,000 × 3 ÷ 103 = 2,912.62 paise → tax ₹29.13, taxable ₹970.87.
6. **Display** (rule 12): `formatINR` → `₹1,24,999`; paise shown only when not zero (`₹1,24,999.50`), or always
   with `alwaysShowPaise` (invoices). Negative: `-₹500`. Indian grouping is done by our code, not by `Intl`, so it
   is the same on every server and browser.

## Alternatives
- Round half to even (banker's rounding): fewer cumulative errors over millions of lines, but unusual on Indian
  invoices and harder to explain to a CA. Half away from zero is what people expect.
- Rounding tax at invoice level instead of line level: the CLAUDE.md rule fixes line level; invoice totals are the
  sum of the lines.
- A decimal library (bignumber.js, already inside Medusa) for our code: not needed for whole paise, and
  integers make database constraints simple.
- Storing rupees as `NUMERIC` in our tables: works, but integers make "never negative" and "refund ≤ captured"
  checks (rule 5) exact and cheap.

## Consequences
- **To confirm with the CA before Phase 8 invoices** (already an owner action): GST rounding at line level, half
  away from zero, to the paisa.
- BIGINT columns come back from `pg` as text; read them with a checked conversion (to add with the first such table).
- The storefront needs `formatINR` too; when it does, the display part moves to `packages/shared` with its tests.
