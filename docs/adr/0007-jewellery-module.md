# ADR 0007: Jewellery details in their own Medusa module

Date: 22 Dec 2026 · Status: accepted · Task 3.1
PRD: §13, §14.5 (PD-05 to PD-08), §18, §20, Appendix D; AD-01

## Context
Medusa's product has no fields for finish, stones, MRP, disclosure line and the other Appendix D columns. We may not
change Medusa's own tables (rule 15). The MRP must never be below the selling price (Legal Metrology).

## Decision
1. **Module `jewellery`** with `product_details` (one per product), `variant_details` (one per size), an MRP history,
   the code counters and an empty `real_metal_details` (used only if Q9 becomes "yes"). MRP is BIGINT paise.
   `metadata` was not used: it has no types, checks or indexes.
2. **1:1 by unique `product_id` / `variant_id`** plus read-only module links, so `query.graph` can join them without
   a link table that could go out of step.
3. **Where the selling price lives:** in Medusa's Pricing Module. A variant is linked to a price set
   (`product_variant_price_set`), which holds `price` rows in rupees; a sale is a price list with its own rows.
   Our tables never copy it as a second truth; `src/lib/money.ts` converts.
4. **Selling price ≤ MRP** compares two modules, so a CHECK constraint can't do it. It is checked inside the
   workflows of every way in: product and variant hooks, saving details, the import, and a request check on Medusa's
   price-list routes (these have no hook), also when an ended sale is opened again. A refusal undoes the whole change. Code: CHECK format, unique; MRP > 0.
   *Added 25 Dec 2026 (audit, finding 4):* the same checks refuse a price below ₹1, and new products and variants
   (`productsCreated`, `productVariantsCreated`) are checked too. ₹1 is the least that Razorpay takes.
5. **Store API:** our own `GET /store/catalog/products/:handle` gives the full page data in one call. Medusa's
   `/store/products` also allows `fields=*product_details,*variants.variant_details` (`allowFields`).
6. **Shared rules** live in `packages/shared/src/catalogue.ts`; the backend keeps an identical copy (as in ADR 0006),
   and a test fails if they differ.

## Medusa APIs used (2.25.1)
Checked in the installed packages (`AGENTS.md`, type definitions and source), which are the exact version we run. The
links are the public pages for the same subjects.

| API | Used for | Page |
|---|---|---|
| `model.define`, `MedusaService`, `Module` | our three modules | https://docs.medusajs.com/learn/fundamentals/modules |
| `defineLink` with `readOnly` | product → details | https://docs.medusajs.com/learn/fundamentals/module-links |
| `createWorkflow`, `createStep`, `when`, `transform`, `runAsStep` | saving with undo | https://docs.medusajs.com/learn/fundamentals/workflows |
| hooks `productsCreated`, `productsUpdated`, `productsDeleted`, `productVariantsCreated`, `productVariantsUpdated`, `categoriesCreated`, `categoriesUpdated`, `categoriesDeleted` | our rules inside Medusa's workflows | https://docs.medusajs.com/learn/fundamentals/workflows/workflow-hooks |
| `query.graph` | reading across modules | https://docs.medusajs.com/learn/fundamentals/module-links/query |
| `defineMiddlewares`, `allowFields` | routes | https://docs.medusajs.com/learn/fundamentals/api-routes/middlewares |
| `defineWidgetConfig`, `defineRouteConfig` | admin screens | https://docs.medusajs.com/learn/fundamentals/admin |

## Alternatives
- `metadata` on the product: rejected (see 1).
- A database trigger on Medusa's `price` table: strongest, but changes a core table and could break upgrades.

## Consequences
- A direct database edit of a price can go around the MRP rule. The listing never shows a
  negative discount, and the nightly check alerts the owner about any price above its MRP. Nobody should edit prices
  by hand (rule 16).
- A new route in a Medusa upgrade that writes prices must be added to the checks. The integration tests list the ways in.
