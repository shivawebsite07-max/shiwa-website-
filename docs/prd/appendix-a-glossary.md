# Appendix A · Glossary

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 64 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The technical words in this document, in plain language.

| Term | Meaning |
|---|---|
| Domain · DNS | The website's address, such as shivajewel.in, rented yearly · the internet's address book that points the domain at our server. |
| VPS | Virtual private server: our own slice of a computer at Hostinger, running 24/7, where the whole store runs. |
| Container · Docker | A sealed box holding one part of the store (website, database…). Docker runs the boxes, so the setup is identical on every server. |
| MERN · Next.js · Medusa | MERN is a popular JavaScript stack. Next.js builds the website customers see. Medusa is the open-source engine behind it: cart, checkout, orders, stock, returns. |
| Database · PostgreSQL | The organised digital ledger of products, customers, orders and money. PostgreSQL is the database software we use. |
| Redis · queue · worker | Fast memory store · a to-do list of background jobs (send WhatsApp, process a webhook) · the program that works through that list. |
| Cloudflare · CDN · WAF | The free service in front of our server: it keeps copies of pages close to visitors (CDN) and blocks attacks and bots (WAF). |
| Managed database · load balancer | A database that the hosting company runs, backs up and keeps a standby copy of · a service that spreads shoppers across several servers (section 8, step 3). |
| Turnstile · Access | Cloudflare's invisible "are you human?" check · Cloudflare's login gate in front of the admin and staging sites. |
| R2 | Cloudflare's file storage, for product images and encrypted backups. |
| Staging | A private copy of the store on a separate server for testing changes before customers see them. |
| CI/CD · GitHub Actions | Automatic testing and deploying of every code change. |
| Payment gateway | A service (Razorpay) that securely takes UPI, card and netbanking payments and sends the money to our bank. |
| Webhook · API | Automatic, signed messages between systems, for example Razorpay telling our store "payment captured". |
| Idempotency | Doing something twice has the same effect as doing it once. A retried refund never pays out twice. |
| Reservation | Stock held for a customer for 15 minutes while they pay, so two people can't buy the last piece. |
| Reconciliation | Matching our records with Razorpay's every 15 minutes, so no payment is left without an order. |
| Ledger · paise | An append-only list of every rupee in or out · amounts stored as whole paise (₹1 = 100 paise) to avoid rounding errors. |
| Backup · WAL · RPO / RTO | Copies of the database. WAL is the database's change log, copied continuously so we can restore to any minute. RPO is the most data we could lose (5 minutes); RTO is how fast we're back (4 hours). |
| Load test (k6) | A rehearsal with hundreds of simulated shoppers, to prove the server copes with a festive rush. |
| VAPT | Vulnerability assessment and penetration test: a formal security test by certified auditors. |
| RBAC · 2FA · audit log | Roles that limit what each staff member can do · a second code at login · a permanent record of every admin action. |
| UPI · COD · RTO · NDR · AWB | Instant bank payment · cash on delivery · return to origin (an undelivered parcel coming back) · failed-delivery report · courier tracking number. |
| Penny drop · chargeback | Sending ₹1 to check a bank account before refunding to it · a customer disputing a card payment with their bank. |
| SKU · PDP · PLP · AOV | Product code (SJ-NS-0142) · product page · category page · average order value. |
| Core Web Vitals | Google's speed scores: LCP (main content appears), INP (response to taps), CLS (layout stability). |
| OTP · DLT | One-time password, sent on WhatsApp (or by SMS) · TRAI's registration that every business needs before sending SMS in India; not needed while OTPs go by WhatsApp. |
| GSTIN · HSN · e-way bill | GST number · product code that sets the GST rate (7117 for imitation jewellery) · a GST document needed for consignments above ₹50,000. |
| HUID · BIS | The 6-digit hallmark ID on real gold (and hallmarked silver) · the Bureau of Indian Standards. Not used for imitation jewellery. |
| DPDP · CERT-In | India's data-protection law (most duties from May 2027) · India's cyber-security agency (incidents reported within 6 hours). |
| UTM · Pixel / Conversions API | Link tags that tell analytics where a sale came from · Meta's tracking for Instagram and Facebook ads. |
| KYC · PWA | Business identity checks by Razorpay and others · a website that can be installed on the phone like an app. |
