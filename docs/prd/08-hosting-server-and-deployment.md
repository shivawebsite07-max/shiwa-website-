# Section 08 · Hosting, server and deployment

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 14 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Hosting stays with Hostinger, as planned, but on a VPS (a private virtual server), not on shared web hosting. This section covers what to buy for a low-cost launch, how to lock it down, how backups work, how changes go live, and how to grow, step by step, when traffic needs it.

### Why a VPS, not Business or Cloud web hosting

- **Apps are put to sleep**
  - Hostinger's documentation says Node.js apps on web and cloud plans "run on demand": the app stops after a period without traffic and starts again on the next request. That means slow first loads at checkout and missed payment webhooks.
- **Missing pieces**
  - No PostgreSQL, Redis or Docker on those plans. Background workers and timers stop whenever the app restarts, and requests are cut off at 120 seconds.
- **A VPS is our own server**: Everything runs 24/7, we choose the software, and we control the security. Hostinger's VPS plans include an India location.

### What to buy: one server at launch

| Server | Plan | Size | Price | Use |
|---|---|---|---|---|
| Production + staging Recommended | KVM 2 | 2 vCPU · 8 GB RAM · 100 GB NVMe · 8 TB traffic | ₹799 a month on a 24-month term: ₹19,176 upfront. Renews at ₹1,199 a month. | The live store, plus a staging copy that is switched on only while testing a release |
| Rock-bottom option | KVM 1 | 1 vCPU · 4 GB RAM · 50 GB NVMe | ₹599 a month on a 24-month term: ₹14,376 upfront. Renews at ₹999 a month. | Production only; staging on the developer's laptop. Little headroom: not recommended for the money it saves. |
| Later, if needed | KVM 4 →8 | 4 vCPU · 16 GB → 8 vCPU · 32 GB | KVM 4 ₹1,099 a month intro, renews ₹2,399; KVM 8 ₹2,199, renews ₹4,399 | Upgraded in place in about 10 minutes, files kept (see "Growing" below) |

Hostinger's December 2026 introductory prices for a 24-month term; GST may be added at checkout. Shorter terms cost less upfront but more each month. Choose the India location; Hostinger doesn't name the city for VPS, and reviews place it in Mumbai, so confirm it in hPanel when buying.

> WHY ONE KVM 2 IS ENOUGH TO LAUNCH

> The launch target is about 100 people on the site at the same moment, which is roughly 2,000–5,000 visits a day, with up to 10 orders a minute at peak. Cloudflare serves most page views from its cache, so the server mainly handles search, carts and checkout. The store needs about 2–3 GB of memory, because Medusa runs as one process at launch, which leaves room in 8 GB for the staging copy. Code is built on GitHub's free servers, not on ours. The load test before launch (T40) proves the target and records where the server starts to struggle.

### What runs on the server

| Container | Job | Reachable from |
|---|---|---|
| Caddy (or Nginx) | HTTPS with Cloudflare's origin certificate; routes traffic to the apps | Cloudflare only (ports 80 and 443) |
| storefront | The Next.js customer website | Through Caddy |
| medusa | Store API, admin API, admin dashboard, background jobs, webhook processing, reconciliation. One process at launch; split into server + worker in step 1 of "Growing". | Through Caddy; the admin subdomain sits behind Cloudflare Access |
| staging copy | The same containers with their own database, Razorpay test keys and memory limits. Started only while testing. | Cloudflare Access only |
| postgres · redis | Database · cache, queues and locks | Internal only, never from the internet |
| backup agent | WAL-G or pgBackRest: continuous, encrypted database backup to R2 | Outbound only |

### Locking the server down

- **SSH with keys only; password and root login turned off**
  - SSH open only to the developer's IP addresses, or through a private network tool such as Tailscale
  - Hostinger's hPanel firewall plus ufw on the server: ports 80 and 443 accept only Cloudflare's IP ranges fail2ban against repeated login attempts
  - Automatic security updates, with reboots in a night-time window
- **Containers run as non-root users, with memory limits**
  - PostgreSQL and Redis never reachable from the internet
  - Clock synced with NTP (CERT-In asks for time sync with Indian government time servers)
  - Alerts for disk (at 80%), memory and CPU
  - One login per person; no shared accounts

### Cloudflare in front (free plan)

The domain stays registered at Hostinger, and its nameservers move to Cloudflare. Turn off Hostinger's own CDN first. SSL mode "Full (strict)", with a Cloudflare origin certificate on the server. WAF managed rules. The one free rate-limit rule covers the login and OTP paths, and the app adds its own limits. Turnstile on OTP and checkout. Cloudflare Access protects admin. and staging. subdomains, so only named staff can even load them. Cache rules from section 10. Webhook paths skip the bot checks. Because the server accepts traffic only from Cloudflare's IPs, nobody can get around these protections by calling the server's IP address directly.

### Backups and restore

| Layer | What | How often | Kept / where |
|---|---|---|---|
| Hostinger VPS backup | An image of the whole server | Weekly (free) | A few recent copies, at Hostinger |
| Continuous database backup | Every database change (WAL archiving), plus a weekly base copy | Continuous | 30 days, encrypted, in Cloudflare R2 |
| Nightly database dump | A full logical copy (pg_dump) | Nightly | 30 days, plus month-end copies for 12 months, encrypted, in R2 |
| Images and uploads | Original files | Stored in R2 from the start | R2, with versioning |
| Code and server setup | Everything as code | Every change | GitHub (business account) |
| Secrets | Environment files and keys | When changed | Business password manager |

> **Targets**
>
> Lose at most 5 minutes of data (RPO), and be back online within 4 hours (RTO), aiming for 2. Hostinger's free backups are only weekly, which is why the database has its own continuous backup. Losing a week of orders would be a disaster. Before launch, restore onto a fresh VPS and time it. Repeat every month for the first 3 months, then every quarter. The backup storage fits in R2's free tier at our size.

### How changes go live

1. Code pushed To the business's GitHub repository.
2. Tests + build GitHub Actions runs the tests and builds Docker images.
3. Staging Deployed to staging automatically.
4. Approve Checked on staging, then one click approves production.
5. Production Deployed at a quiet hour. Rolling back means redeploying the previous version.

The whole server setup lives in code: Docker Compose files and a setup script. So a new server can be rebuilt from scratch in under an hour. A dashboard such as Coolify or Dokploy (Hostinger has templates for both) is optional. It uses memory, so we start without one.

> **One server is a single point of failure**
>
> If the VPS dies, the site is down until it's restored onto a new one. At our traffic, that's acceptable only if the restore has been practised. The growth path at the end of this section removes this weakness step by step, when the business can afford it.

### Email that reaches the inbox

Order emails go out through a transactional email service: Resend or Brevo on a free plan at launch, then Amazon SES as volume grows. They never come from Hostinger mailboxes, or confirmations end up in spam. Set up SPF, DKIM and DMARC on the domain. Hostinger business email is still used for staff mailboxes (orders@, support@).

### Growing: one step at a time

Spend on servers only when real traffic proves the need, and follow this one path. Steps 1 and 2 are 10- minute upgrades of the same Hostinger server, with nothing to rebuild. Step 3 is for a much bigger business.

| Step | Move up when… | What changes | Server cost a month | Downtime |
|---|---|---|---|---|
| 0 · Launch KVM 2 | — | One server: storefront, Medusa as one process, PostgreSQL, Redis. Staging switched on only while testing. | ₹799 (₹19,176 prepaid for 24 months); ₹1,199 after renewal | — |
| 1 · Upgrade KVM 4 | Any of these: CPU above 70% at peak for a week; memory above 85%; checkout slower than 1.5 s (95th percentile); the pre-sale load test fails | Upgrade in hPanel; files and data stay. Medusa splits into a server and a background worker. | ₹1,099 intro; ₹2,399 after renewal | About 10 minutes |
| 2 · Upgrade KVM 8 | The same triggers fire again on KVM 4 | Upgrade in hPanel. Search moves to Meilisearch. Staging moves to its own small VPS, so testing never slows the shop. | ₹2,199 intro; ₹4,399 after renewal; + ₹599 for a KVM 1 staging server | About 10 minutes |
| 3 · Multi-server | KVM 8 isn't enough at peak, or an hour of downtime costs more than the extra hosting | A managed database with a standby copy and automatic backups, and two or more app servers behind a load balancer. The provider is chosen at that time, with an Indian data centre. | Several times step 2; quoted when needed | 30–60 minutes once, at night |

Hostinger's December 2026 introductory prices, 24-month term; GST may be added. A mid-term upgrade is billed for the months left, and hPanel shows the amount first.

How we know it's time. Each week the developer checks server metrics and Sentry against the step 1 triggers. Three weeks before each big sale, the load test runs again; if the expected crowd is above the measured breaking point, upgrade before the sale, not during it. The owner approves each step, because each one raises the monthly bill.

> **Why not start on a big cloud platform**
>
> The big cloud platforms cost several times more than a VPS for the same processor and memory, and they bill separately for data transfer, backups and load balancers. What they add (a managed database with automatic failover, load balancers, auto-scaling) matters for a much bigger store and is wasted money at 100 shoppers. A slow site is almost always fixed by step 1 in 10 minutes, and because the store is built to move (below), the choice of provider can wait.

### Built to move, from day one

Part of the developer's brief, so every step stays an upgrade, not a rebuild.

- **Everything in Docker; no Hostinger-only features.**
  - Every setting and secret in environment variables.
  - Images and uploads in Cloudflare R2 (S3-style).
  - Plain PostgreSQL and Redis, no unusual add-ons.
- **App containers keep nothing on their own disk.**
  - Background jobs can run in their own container.
  - DNS on Cloudflare: a move is one IP change.
  - Restore drills (T28) use a fresh server.
