# ADR 0009: Product codes, redirects and the catalogue import

Date: 22 Dec 2026 · Status: accepted · Tasks 3.2 and 3.3
PRD: §13, §16, §18, Appendix D; AD-01, T26

## Decision
1. **Codes** come from a counter row per prefix, raised in one SQL statement, so 25 people asking at once get 25 codes.
   A gap is fine; a code is never given twice, also not after its product was deleted. Numbers count per prefix (owner,
   21 Dec 2026), so “0142” can belong to several pieces: search then shows those. 9001 and above stay for dummies.
2. **Size suffix**: `SJ-BG-0310-2.6` only when a product has several sizes.
3. **Addresses** end with the code, and a code can't be changed. Every product and category address is recorded.
   When it changes, a 301 is written in the same workflow. Existing redirects are pointed at the new address, so there
   is always one hop and never a loop. `GET /store/redirects/resolve?path=` answers the storefront.
4. **Import = one workflow per product.** If a step fails, that product is undone (photos too) and the others go on.
   Each product is compared with the shop again just before it is saved, so running twice changes nothing.
   A row with an error is left out. A size that is missing in the sheet is an error, never a silent delete.
   *Added 22 Dec 2026 (review):* what the owner confirms is the report. If the shop changed between check and confirm,
   an unchanged stock count keeps the live count, and any other surprise refuses that row instead of overwriting it.
   One worker at a time per import (Medusa's Locking Module), and one confirmed import at a time (advisory lock).
5. **Background work uses Medusa's Redis event bus**, which is BullMQ inside (3 tries, exponential backoff). A second
   BullMQ set-up of our own was agreed but isn't needed yet, so the package was not added. An import does 5 products,
   then queues itself again. The bus now handles 5 events at once, so a big photo check doesn't delay the others.
   After 3 technical failures the job stops and the owner gets a Telegram alert (rule 9).
6. **Photos**: type is read from the bytes (JPEG, PNG, WebP), at most 10 MB. EXIF, GPS and comments are cut out without
   re-compressing; the turn-the-photo flag is kept. This needs no image library (`sharp` was agreed but not added).
7. **New packages**, exact versions: `csv-parse` 7.0.2, `yauzl` 3.4.0, and `multer` 2.5.0 for the upload form (Medusa
   already uses it itself). Free, MIT.
8. The uploaded sheet and ZIP wait in `CATALOGUE_IMPORT_DIR` (not public) and are deleted after the import, or 7 days
   after an import nobody confirmed.

## Alternatives
- Medusa's own product CSV import: its format has none of our columns.
- All products in one transaction: one wrong product would stop 500 good ones.

## Consequences
- A stock number changed in the sheet **replaces** the one in the shop. A sheet exported long ago can undo sales made
  since; the report shows every such change (`stock_qty: 4 → 5`), and the page says to export a fresh sheet first.
- Cloudflare's free plan stops uploads above 100 MB. For more photos: several ZIPs, or the storage folder `incoming/`.
