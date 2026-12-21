# Appendix C · Tools and services

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 70 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The full toolset, the free-plan limits we rely on, and when each one starts to cost money. Choose equivalents only if the developer has a strong reason.

| Need | Tool | Free-plan limit we rely on | Pay when |
|---|---|---|---|
| Storefront | Next.js + Tailwind (Medusa starter) | Open source | — |
| Commerce engine | Medusa v2 (MIT) | Open source; roles not included | Never for us; we build roles |
| Database, cache | PostgreSQL, Redis | Open source, on our VPS | — |
| Servers | One Hostinger KVM 2; later KVM 4, then KVM 8 | Prepaid term (section 8) | When the growth triggers in section 8 fire |
| Edge and security | Cloudflare: DNS, CDN, WAF, Turnstile, Access | 5 custom WAF rules, 1 rate-limit rule, Access for up to 50 users, Turnstile unlimited | If we need more rules (Pro plan) |
| Files and backups | Cloudflare R2 | 10 GB storage, no download fees | Above 10 GB: about US$0.015 a GB a month |
| Backups | WAL-G or pgBackRest; pg_dump | Open source | — |
| Code and deploys | GitHub + Actions, Docker Compose | Private repositories; 2,000 Actions minutes a month | If builds exceed the minutes |
| Email | Resend or Brevo; later Amazon SES | Resend 3,000 a month (100 a day); Brevo 300 a day | Busy festive months |
| Errors | Sentry | 1 user, 5,000 errors a month | When a second developer joins |
| Uptime | UptimeRobot or Better Stack | UptimeRobot: 50 checks every 5 minutes; Better Stack: 10 checks every 3 minutes | For 1-minute checks |
| Payments | Razorpay; Cashfree (P2) | No fixed fee; about 2% per payment | Per payment |
| Shipping | Shiprocket; Porter or Borzo | Lite plan ₹0 a month | Paid plan for lower rates at volume |
| WhatsApp · SMS | WhatsApp Cloud API · MSG91 (later) | WhatsApp: 1,000 free customer-service replies a month | Per message; SMS only once added |
| Analytics | GA4, Search Console, Meta Pixel + CAPI, Clarity | Free | — |
| Consent banner | Open-source (for example Klaro or Orestbida's CookieConsent) | Free | — |
| Testing | Vitest, Playwright, k6, OWASP ZAP, Lighthouse | Free | — |
| Passwords | Bitwarden (organisation) or 1Password | Bitwarden has a free 2-person organisation | When more staff need access |
| Owner alerts | Telegram bot or WhatsApp | Telegram bots are free | — |
