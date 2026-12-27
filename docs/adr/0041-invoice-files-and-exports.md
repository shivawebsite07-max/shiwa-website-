# ADR 0041: PDFs of invoices, who may open them, and the monthly files

Date: 28 Dec 2026 · Status: accepted · Phase 8 (Task 8.2)
PRD: OP-03, AD-05, AD-10, §12, §19. Extends ADR 0012, 0015, 0037, 0038 and 0040.

## Context
Customers and the accountant need files. The live server has little memory and also runs the shop, so a browser that prints pages (headless Chrome) is out. An invoice has ₹ and may have a name in Hindi; the fonts that every PDF reader has know neither.

## Decision
1. **`pdfkit` 0.21.0** draws the A4 page (MIT, no program outside Node). `@types/pdfkit` 0.17.7 for the types, `unpdf` 3.1.0 only in tests, to read the text back. The owner allowed all three. Font: **Noto Sans** (regular and bold, Open Font License), in `apps/backend/data/fonts`; it has ₹ and Hindi letters.
2. **The same document always gives the same file:** only what was saved with it is drawn, also its date. So a lost file can be made again.
3. **Made after the order, never with it.** The minute job (`makeDocumentFiles`) takes documents without a file, one worker for each, and puts the PDF into the private storage. After an error it waits 2, 4, 8 … minutes, 6 hours at most; the owner hears of it after the fifth time. Then it announces
   `invoice.ready` or `credit_note.ready`; Task 10.1 sends the email.
4. **A bucket of its own** (`S3_DOCUMENTS_BUCKET`), because photos go after 6 months and invoices don't. The program refuses to start its storage when two of the three buckets have the same name.
5. **Nobody gets a lasting address.** Customers ask `GET /store/orders/:id/tax-documents/:document_id`, which checks that the document belongs to an order of theirs (or of their guest's pass) and gives a link that ends after 10 minutes. Staff use `/admin/tax-documents/:id/file`.
6. **Seven sheets a month** (CSV): invoices, credit notes, sales by state and rate, sales above ₹1 lakh to other states, HSN summary, documents issued, refunds. They follow the parts of the return GSTR-1. **No names, addresses or phone numbers:** the return doesn't ask for them for sales to people. Text that a
   spreadsheet would run as a formula is made harmless.
7. **The accountant's email** on the 2nd of the month is built and switched off (Shop settings → GST invoices). It is tried again every hour, later and later. Normally it comes once; if the server stops right after sending, it comes twice (ADR 0043).
8. **Evidence for a bank** (ADR 0038) now has the invoice, too.

## Alternatives
- Headless Chrome or Puppeteer: heavy, and one more thing to keep safe.
- `pdf-lib`: made for changing PDFs that exist; every line break would have to be worked out by us.
- Drawing the PDF each time somebody opens it: no storage needed, but a later version of the program would show an old invoice differently.
- Excel files: CSV opens in Excel, and needs no package.

## Consequences
- `pdfkit` contains an ES module. Node loads it, Jest can't with `require`. So it is loaded with `import()` when the first PDF is drawn, and Jest leaves `import()` alone (`jest.config.js`).
- The folder `apps/backend/data` must be copied to the server (Task 2B.1), and the bucket must be made (2B.2).
- The logo is a place holder until the owner has one (Task 13.4). The GST portal's own upload format isn't made: the accountant enters or imports the sheets.
- Proof: `pdf.test.ts` (the text of three documents), `tax-documents.spec.ts` (links that end, other people's documents, sheets that agree with each other), `disputes.spec.ts`.
