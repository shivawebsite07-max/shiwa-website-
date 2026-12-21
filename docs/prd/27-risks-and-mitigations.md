# Section 27 · Risks and mitigations

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 61 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

What could go wrong, how likely it is, and what we do about it in advance.

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Lost orders, double charges or double refunds from a payment bug | Medium | High | Rules in sections 10–11 enforced by the database; webhook log; 15- minute reconciliation; tests T29–T42; independent code review. |
| The one server fails, or data is lost | Low | High | Continuous encrypted backups in R2; a timed restore drill; server rebuilt from code in under an hour (runbook 7). |
| Hacked server or admin | Low– Medium | High | Only Cloudflare can reach the server; SSH keys only; Access and 2FA on admin; roles; audit log; dependency updates; scan, review and VAPT. |
| Traffic spike after a viral video slows the site | Medium | High | Cloudflare cache; load test finds the breaking point (T40); KVM 4 upgrade in about 10 minutes; switches to pause checkout gracefully. |
| Moving to a bigger setup later is harder than expected | Low | Medium | "Built to move" rules from day one; the monthly restore drill onto a fresh server is the rehearsal (section 8). |
| High COD refusals (RTO) | High | High | COD limit, WhatsApp confirmation, prepaid saving, block repeat refusers; P2 risk-scored checkout. |
| Return fraud: a different piece sent back | Medium | Medium | Numbered tags, weights, packing photos and video, QC screen (sections 11 and 17). |
| Piece sold in the shop is still sold online | High | Medium | "Sold in store" screen; one stock list; atomic reservations (T42); stock buffer for bestsellers. |
| Product looks different in person | Medium | High | True-colour photos, video, scale shot, honest plating labels, QC before dispatch. |
| Dependence on one developer | Medium | High | Business-owned GitHub and accounts; IP clause; documentation and runbooks; a widely used stack (TypeScript, PostgreSQL, Medusa); second-developer review. |
| A Medusa upgrade breaks something, or a community plugin is abandoned | Medium | Medium | Pinned versions; quarterly upgrades tested on staging first; our own Razorpay module; few third-party plugins. |
| Build costs or time overrun | Medium | Medium | Fixed price by milestone; lean scope with a clear P2 list; weekly demo on staging. |
| Payment or WhatsApp approval delays | Medium | Medium | Apply in week 1 with policy pages live on a "coming soon" site; open a Cashfree account as a backup. |
| Fake orders or OTP message fraud | Medium | Medium | OTP caps per number and IP; Turnstile; Indian numbers only; OTP spending alert; hold flag. |
| New rules (E-Commerce Amendment Rules from January 2027; DPDP from May 2027) | High | Medium | Price history, country of origin, consent records and breach plan are built in from launch; a lawyer checks the final text. |
| Misleading-claim complaints ("real gold") | Low | High | Wording rules; disclosure on every product; train everyone who writes titles and captions. |
| Courier delay or damage in transit | Medium | Medium | Good packaging, several couriers through Shiprocket, protection on parcels worth ₹2,500+, packing photos. |
| Owner's time stretched across store, videos and online orders | High | Medium | Written routines, phone-friendly staff screens, owner alerts, hire operations help at about 15 orders a day. |
