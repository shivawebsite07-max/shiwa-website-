# ADR 0001: Catalogue pre-check written in Python (stdlib only)

Date: 21 Dec 2026 · Status: accepted · Phase 0 (Task 0.4)

## Context
The catalogue person needs to check the product sheet (PRD Appendix D) before Phase 1 exists. At this point
there is no Node/pnpm project, but Python 3 is already on almost every machine.

## Decision
`catalogue/tools/validate_catalogue.py` is a single Python file that uses only the standard library.
Its tests are in `test_validate_catalogue.py` and use stdlib `unittest`. Nothing needs to be installed.
It is a **helper for people**. It is not the source of truth.

## Alternatives
- Wait for the TypeScript importer (Phase 3): this would leave the catalogue unchecked for weeks.
- Google Sheets data validation: it can't check images, codes against sub-categories, or banned wording.
- Write it in TypeScript now: there is no toolchain yet, and the owner would have to install Node first.

## Consequences
- The rules now exist in two places once Phase 3 builds the server importer (AD-01). Phase 3 must port
  every rule and every test case from this file into the TypeScript importer, which is authoritative.
  After that, either remove this script or generate its rule lists from the same source.
- The allowed lists (categories, filters, sizes) are copied from PRD §13. Changing a list means changing
  this file, `catalogue/README.md` §3 and, later, the store's filter settings.
