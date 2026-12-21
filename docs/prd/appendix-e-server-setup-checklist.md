# Appendix E · Server setup checklist

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 72 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

The technical setup in the first three weeks, in order. The developer does it with the owner present, so every account is in the business's name. It's all written as code and scripts, so it can be repeated on a new server.

| # | Step | Details |
|---|---|---|
| 1 | Accounts | In the business's name: Hostinger, Cloudflare, GitHub organisation, password manager. The owner is admin; the developer is invited. |
| 2 | Buy the server | One KVM 2, India location, Ubuntu 24.04 with Docker. Confirm the data-centre city in hPanel. Add a 2–4 GB swap file as a safety margin. |
| 3 | First login | Create a named admin user with SSH keys; turn off password and root login; time zone Asia/Kolkata; time sync with NIC or NPL time servers. |
| 4 | Firewall | hPanel firewall + ufw: SSH only from the developer's IPs (or Tailscale); 80/443 only from Cloudflare's IP ranges. fail2ban. Automatic security updates. |
| 5 | Cloudflare | Add the domain; turn off Hostinger's CDN; switch nameservers. SSL Full (strict) with an origin certificate. WAF managed rules; one rate-limit rule on login and OTP paths; webhook paths skip bot checks; Turnstile keys; Access in front of admin. and staging. |
| 6 | Application stack | Docker Compose: Caddy, storefront, Medusa (one process at launch; server and worker from step 1 of the growth path), PostgreSQL, Redis. Memory limits, non-root users, health checks, restart policies. Secrets in an environment file from the password manager, never in Git. The staging copy has its own containers, database and test keys, with memory limits, and starts only while testing. |
| 7 | Backups | WAL-G or pgBackRest to R2 (encrypted, continuous), nightly pg_dump, retention rules. Then a first restore onto a fresh server, timed. |
| 8 | Deploys | GitHub Actions: type checks, tests, image builds; automatic deploy to staging; manual approval for production; one-command rollback. |
| 9 | Email | Verify the domain at Resend or Brevo; SPF, DKIM and DMARC records (DMARC at "none" for a week, then "quarantine"). Staff mailboxes on Hostinger email. |
| 10 | Monitoring | Sentry on storefront and backend; outside uptime checks on home, product, checkout and the health check; disk and memory alerts; business alerts to the owner's Telegram or WhatsApp. |
| 11 | Payments | Razorpay test keys on staging; webhook URL and secret; events for payments, orders and refunds. Live keys only on production, entered by the owner. |
| 12 | Other services | Shiprocket API user; WhatsApp Cloud API number, INR billing and approved templates, including the OTP (authentication) template. |
| 13 | Analytics and search | GA4, Search Console, Meta Pixel + Conversions API, Clarity, consent banner. Staging blocked from Google and behind Access. |
| 14 | Handover | README, architecture notes and runbooks in the repository; all credentials in the business's password manager; the owner logs in to every service once to confirm access. |
