# Section 12 · Security

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 25 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The rules every line of code follows. Most security holes in custom-built stores come from a short list of mistakes, and this section closes each one. The server itself is locked down in section 8.

| Area | Rule | Checked by |
|---|---|---|
| Card data | Use Razorpay's hosted checkout. Card numbers never touch our servers, which keeps us out of most of the card-security standard (PCI DSS). | Code review |
| Every rupee | The server recalculates price, discount, tax, shipping and COD fee at checkout, and creates the Razorpay order for that amount. The order is confirmed only if the webhook amount matches. Totals sent by the browser are ignored. This is the most common hole in custom stores. | T33 |
| Ownership | Every request for an order, address, invoice, return or review checks that it belongs to the logged-in customer. Changing an ID in the URL must never open someone else's data. Use random IDs, but treat the ownership check as the real protection. | T34; a test for every endpoint |
| OTP login | Limits per phone number, per IP address and per day. Cloudflare Turnstile. Indian numbers only. An OTP is valid for 5 minutes with 5 attempts, and stored hashed. A daily cap on OTP message spending, with an alert, so bots can't trigger thousands of messages overnight. | T21, T37 |
| Admin panel | Its own subdomain behind Cloudflare Access, which is free for small teams, or an IP allowlist. Two-factor login, staff roles from section 5, session timeouts, and an audit log of who changed which price and who approved which refund. | T22, T38 |
| Coupons | Uses are counted atomically in the database, with per-customer limits, and validated on the server at payment time. | T35 |
| Input and output | Validate every input against a schema (Zod). Query the database only through the ORM's parameterised queries. Never render raw HTML from users. | Code review, ZAP |
| Browser protection | HTTPS only, with HSTS. A Content-Security-Policy, and no framing by other sites. Cookies are HttpOnly, Secure and SameSite. CSRF protection on cookie sessions. CORS allows only our own domains. | Header scan, ZAP |
| Uploads | Return and review photos and videos have type and size limits. They're stored in R2, not on the server, and served from a separate domain. Location data (EXIF) is stripped from photos. | Upload tests |
| Secrets | Never in Git. Kept in the server's environment file, readable only by the app, and in the business password manager. Separate test and live keys, changed when someone leaves. GitHub secret scanning on. | CI scan |
| Dependencies | Commit lockfiles. Renovate or Dependabot opens update requests. Pin Docker image versions. A monthly patch window, on staging first. Dependency audit in CI. | CI |
| Logs | Structured logs with a request ID. Never log OTPs, tokens, card or bank details, or full addresses, and mask phone numbers. Keep logs for one year: the DPDP Rules ask for at least a year, and CERT-In asks for 180 days. Keep them on the India server, with an encrypted copy. | Log review |
| Bots and fraud | Cloudflare WAF managed rules and rate limits. Turnstile on OTP and checkout. Velocity rules for the same phone, address or IP placing many COD orders. A review queue for high-value or risky orders (AD-17). | Monthly review |

### Security testing before launch

- **Automated · free**: OWASP ZAP baseline scan of staging in CI, dependency audit, secret scanning, SSL Labs and security-header checks. Every release.
- **Second pair of eyes · ₹10–25K**: A second experienced developer spends 1–2 days reviewing the payment, refund, login and admin code. Required before launch.
- **Formal test (VAPT) · get quotes**: A CERT-In-empanelled auditor tests the live-like staging site. Do it before launch if the budget allows, and before the first big festive sale at the latest (decision 5). Fix every high and critical finding.

### Incident plan (written before launch)

| # | Step | Who | When |
|---|---|---|---|
| 1 | Contain: block access, change keys and passwords, take the admin panel offline if needed | Developer | Immediately |
| 2 | Preserve evidence: logs, a server snapshot, timeline notes | Developer | Within 1 hour |
| 3 | Report to CERT-In if it's a reportable cyber incident | Owner and developer | Within 6 hours of noticing it |
| 4 | If personal data was affected: notify the Data Protection Board and affected customers as the DPDP Rules require | Owner, with a lawyer | Customers: without delay. Board: without delay, then a detailed report within 72 hours. (DPDP Rules apply from 13 May 2027; follow them from launch.) |
| 5 | Fix the cause, restore if needed, and write a short review of what to change | Developer and owner | Within 1 week |

A one-page contact sheet (developer, owner, Razorpay, Shiprocket and Hostinger support, CERT-In reporting address, lawyer) is printed and kept in the shop.
