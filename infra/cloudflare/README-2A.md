# Phase 2A set-up guide: Cloudflare, Pages, Turnstile, tunnel, Sentry, Telegram, UptimeRobot

Step by step, for the owner. Everything here is on a **free plan** (₹0). Do the parts in order; each one ends
with a check. The domain is connected **last**, just before launch (part 10). Until then everything works
without it.

**Before you start**
- Use the business Google account for every sign-up, and turn on two-step login on each one (decision 3).
- Every password, token and key goes into **Bitwarden**, never into Git, WhatsApp or email. The repository is
  public (CLAUDE.md rule 11).
- Test keys only on your computer. Live keys only on the production server (Phase 2B onwards).
- Screens change. If a button has moved, look for the same words nearby. If something below doesn't match
  what you see, tell Claude what the screen shows.

| Part | What | Time |
|---|---|---|
| 1 | Cloudflare account (no domain yet) and the free-plan limits | 10 min |
| 2 | R2 storage: buckets and keys | 20 min |
| 3 | Turnstile (the "are you human" check) | 10 min |
| 4 | Cloudflare Pages: the coming-soon site | 20 min |
| 5 | Webhook tunnel to your computer, and the URLs for Razorpay, Cashfree and Meta | 10 min |
| 6 | Sentry (errors) | 15 min |
| 7 | Telegram owner alerts | 10 min |
| 8 | UptimeRobot (is the site up?) | 10 min, after Phase 2B |
| 9 | Final checks | 10 min |
| 10 | Connect the domain (**do this last**) | 1 hour, before launch |

---

## 1 · Cloudflare account

1. Go to **dash.cloudflare.com** → **Sign up**. Use the business email. Choose the **Free** plan if asked.
2. **Profile** (top right) → **Authentication** → turn on **Two-factor authentication** (an authenticator app).
   Save the backup codes in Bitwarden.
3. When Cloudflare asks you to "add a site/domain", **skip it** for now (part 10 does it before launch).
4. Note your **Account ID**: home page → the three dots next to your account name → **Copy account ID**, or
   **R2** → right side. It is not secret, but keep it in Bitwarden with the rest.

**Free-plan limits that matter to us.** Check them once on Cloudflare's pricing pages; they change from time to
time. The numbers below were correct as far as we know in Dec 2026 (⚑ = verify on the page).

| Service | Free limit | Our use at launch | Watch out |
|---|---|---|---|
| R2 storage | 10 GB stored, 1 million writes and 10 million reads a month, no download fees ⚑ | Product photos ~2–3 GB, invoices tiny | A payment card is needed to turn on R2, even at ₹0. Past the free amount it bills per GB |
| Pages | 500 builds a month, 20,000 files per site, 25 MB per file ⚑ | A few builds a week, ~15 files | Only builds when `apps/coming-soon`, `content` or the lock file change (part 4) |
| Turnstile | Free, unlimited checks ⚑ | Login, contact form | — |
| Tunnel (cloudflared) | Free | One tunnel, webhooks only | Quick-tunnel address changes every start (part 5) |
| DNS, SSL, CDN, WAF (after part 10) | Free plan: 5 custom WAF rules ⚑, free SSL | 2–3 rules | Bot Fight Mode can block webhooks (part 10) |

**Check:** you can log in with two-factor, and the home page shows no domain. That's fine for now.

---

## 2 · R2 storage: buckets and keys

R2 stores product photos, invoices and backups. Each bucket gets its own key, which can open only that bucket
("least permission"): a leaked laptop key can't touch real invoices or backups.

1. Left menu → **R2 Object Storage** → **Get started / Purchase R2** (free plan; it asks for a card).
2. **Create bucket**, four times. Location: **Automatic** with the hint **Asia-Pacific (APAC)** if offered.
   Default storage class: **Standard**.

| Bucket name | What goes in | Public? | Used from |
|---|---|---|---|
| `shiva-jewel-dev` | Test photos from your computer | Yes, test address only (step 6) | Your computer only |
| `shiva-jewel-media` | Real product photos | Yes, later through `media.<domain>` (part 10) | Production server |
| `shiva-jewel-private` | Invoices and other private order files | **Never** | Production server |
| `shiva-jewel-backups` | Database backups (Phase 2B) | **Never** | Backup job only |

3. Leave **public access off** on all four for now (step 6 opens only the dev bucket) (**Settings** → **Public access**: "Not allowed"). The
   media bucket is made public in part 10, through the domain, not the `r2.dev` address (that address has
   no caching and is rate-limited; Cloudflare says it's for testing).
4. **Backups bucket only:** **Settings** → **Object lifecycle rules** → add a rule "delete objects older than
   **35 days**" (Phase 2B fixes the exact retention). If you see **Bucket lock rules**, add one that keeps
   objects for **7 days**, so even a stolen key can't delete the last week of backups. ⚑ (if your dashboard has
   no lock option, skip it and tell Claude.)
5. **Keys.** R2 overview → **Manage R2 API tokens** (or **API** → **Manage API tokens**) → **Create API token**:
   - Name: `shiva-jewel-dev-laptop` · Permission: **Object Read & Write** · **Apply to specific buckets
     only** → `shiva-jewel-dev` · TTL: forever (or a year) · no IP filter.
   - Cloudflare shows an **Access Key ID**, a **Secret Access Key** and the **S3 endpoint**
     (`https://<account id>.r2.cloudflarestorage.com`). The secret is shown **once**: put all three in
     Bitwarden now.
   - Make the production keys later, in Phase 2B (one for `media` + `private`, read and write; one for
     `backups`, write only if offered, otherwise read and write). Don't create them now: unused keys are risk.
6. **Dev bucket only: let the shop show its photos.** Open `shiva-jewel-dev` → **Settings** → **Public Development
   URL** → **Enable** → type `allow` → **Allow**. Copy the address (`https://pub-….r2.dev`). Anyone with a photo's
   address can now open it, so this bucket is for test photos only: never invoices or customer files. (Menu names
   from Cloudflare's docs, Dec 2026 ⚑.)
7. On your computer, put these in the file `.env` in the main project folder (never commit it). If a line is already
   there, change it instead of adding a second one:

   ```
   FILE_STORAGE=s3
   S3_BUCKET=shiva-jewel-dev
   S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   S3_FILE_URL=<the https://pub-….r2.dev address from step 6>
   S3_ACCESS_KEY_ID=<from Bitwarden>
   S3_SECRET_ACCESS_KEY=<from Bitwarden>
   S3_REGION=auto
   S3_PREFIX=dev
   ```
8. Run `pnpm dev:up`, then `pnpm storage:test`. It saves, opens and deletes one tiny picture and says
   "Photo storage works", or which line to correct.
9. Products imported **before** the change keep their old photos on your computer, and importing them again changes
   nothing ("unchanged"). To move the sample products to R2, start empty: `pnpm dev:reset` (deletes all local shop
   data), `pnpm dev:up`, then import again. Photos put in the bucket by hand for an import go in the folder
   `incoming/` at the top of the bucket, not under `dev/`.

To go back: `FILE_STORAGE=local`, then `pnpm dev:up`.

**A fifth bucket, for photos of parcels and returns (Task 7.4).** Not needed on your computer: there they lie in a folder. Claude tells you when to make it (Task 2B.2):
`shiva-jewel-uploads`, public access **never** on, used from the production server (`S3_UPLOADS_BUCKET`). Phones send their photos straight to it with a link that ends after 15 minutes, so it needs one rule that lets the shop's pages do that:
**Settings** → **CORS policy** → **Add**, with the real address of the shop and of the admin instead of the two examples:

```json
[
  {
    "AllowedOrigins": ["https://www.example.com", "https://admin.example.com"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

**A sixth bucket, for invoices (Task 8.2).** Also only for the live server (Task 2B.2): `shiva-jewel-documents`, public access **never** on (`S3_DOCUMENTS_BUCKET`). It needs no CORS policy, because only the server writes there, and **no lifecycle rule**:
invoices stay for about 7 years (`docs/privacy/retention.md`).

**Check:** four buckets listed, all private except `shiva-jewel-dev`; one token, limited to `shiva-jewel-dev`; secrets in Bitwarden.

---

## 3 · Turnstile

Turnstile is Cloudflare's free "are you human?" check, used on login and the contact form (PRD §12). It has
**test keys** that need no account; the code uses them on your computer.

| Key | Test value (public, from Cloudflare's docs) | Behaviour |
|---|---|---|
| Site key (browser) | `1x00000000000000000000AA` | Always passes, visible widget |
| Secret key (server) | `1x0000000000000000000000000000000AA` | Always passes |
| Site key that always fails | `2x00000000000000000000AB` | For testing the error message |
| Secret that always fails | `2x0000000000000000000000000000000AA` | |

⚑ Confirm these on Cloudflare's Turnstile "Testing" page before Phase 4 uses them.

Real widget (do it now so it's ready; it's used from Phase 4):
1. Left menu → **Turnstile** → **Add widget**.
2. Name `Shiva Jewel`. Hostnames: `localhost` and `shivajewel.pages.dev` (your Pages address from part 4).
   Add the real domain in part 10.
3. Widget mode: **Managed**. "Pre-clearance": **No**.
4. Copy the **site key** and **secret key** into Bitwarden. They stay out of `.env` until Phase 4.

**Check:** the widget is listed with two hostnames; keys are in Bitwarden.

---

## 4 · Cloudflare Pages: the coming-soon site

The site in `apps/coming-soon` (policy pages, contact, grievance officer) gets a free address like
`https://shivajewel.pages.dev`, which you can give to Razorpay, Cashfree and Meta reviewers.

**Important · the safety lock.** A build of the `main` branch is a **live** build. It **stops on purpose** while
any `[DUMMY]` value is left in `content/site.json` (GSTIN, legal name, phone, grievance officer, support
hours), so fake legal details can never reach a reviewer. Replace them (questions Q6, Q7, Q11 in
`docs/decisions.md`), then the live build works. Until then you can still see the site online as a
**preview**: add the variable `SITE_MODE=preview` below, and remove it once the real details are in.
Don't give a preview link to a KYC reviewer.

1. Left menu → **Workers & Pages** → **Create** → **Pages** tab → **Connect to Git**.
2. Connect GitHub. When GitHub asks which repositories, choose **Only select repositories** →
   `shiwa-website-`. Pick it in Cloudflare.
3. Project name: `shivajewel` (this becomes `shivajewel.pages.dev`; if taken, pick another and use it
   wherever this guide says `shivajewel.pages.dev`). Production branch: **`main`**.
4. Build settings:
   - Framework preset: **None**
   - Root directory: *(leave empty: the repository root)*
   - Build command:
     `pnpm install --frozen-lockfile --filter @shiva/coming-soon... && pnpm --filter @shiva/coming-soon build`
   - Build output directory: `apps/coming-soon/dist`
5. **Environment variables** (Production and Preview):
   - `NODE_VERSION` = `22.23.5`
   - `PNPM_VERSION` = `10.28.0`
   - `SKIP_DEPENDENCY_INSTALL` = `1` (our build command installs only what the site needs) ⚑
   - *(Production only, until the real details are in)* `SITE_MODE` = `preview`
6. **Save and Deploy**. The first build takes a few minutes. If it fails, open the log: a list of `[DUMMY]`
   fields means the safety lock is working (see above); anything else, copy the last 30 lines to Claude.
7. After it works: project → **Settings** → **Builds** → **Build watch paths** → Include:
   `apps/coming-soon/*`, `content/*`, `pnpm-lock.yaml` ⚑ (so changes to the shop code don't use up builds).
8. **Branch deployments**: leave on. Other branches get preview addresses with a yellow banner and a "don't
   index" header.

**Check:**
- `https://shivajewel.pages.dev/` opens; footer shows the policies, contact and grievance links.
- `https://shivajewel.pages.dev/policies/returns` opens.
- Browser developer tools → Network → the page's response headers include `content-security-policy` and
  `strict-transport-security`.
- On your computer the same site runs with `pnpm --filter @shiva/coming-soon preview` → http://localhost:8788.

---

## 5 · Webhook tunnel, and the URLs for Razorpay, Cashfree and Meta

Razorpay, Shiprocket and Meta send "webhooks" (automatic messages such as "payment captured") to an internet
address. Until the server exists (Phase 2B), a free Cloudflare **quick tunnel** carries them to your computer.
Only addresses starting with `/hooks/` get through. The shop, the admin and everything else answer "Not found"
from the internet. This is checked automatically every time the tunnel starts.

```bash
pnpm dev:up
```
```bash
pnpm tunnel:up
```
It prints an address like `https://<random-words>.trycloudflare.com` and the exact webhook URLs. Stop it with:
```bash
pnpm tunnel:down
```
Check it any time with `pnpm tunnel:check`.

- It refuses to start unless `APP_ENV=development` (test keys only).
- **The address changes every time you start the tunnel**, so paste the new URL into the test dashboards each
  time. Part 10 gives a fixed address (`dev-api.<domain>`) once the domain is connected.
- Leave it off when you're not testing webhooks.

**Where each provider's webhook URL goes** (test / sandbox dashboards only):

| Provider | Dashboard place (test mode) | URL | Needed from |
|---|---|---|---|
| Razorpay | Dashboard in **Test mode** → Account & Settings → Webhooks ⚑ | `https://<tunnel>/hooks/razorpay` (Razorpay sent nothing to it, 25 Dec 2026: `docs/owner-setup.md`, step 7) | Phase 6 |
| Shiprocket | Settings → API → Webhooks ⚑ (no sandbox: use a test order) | `https://<tunnel>/hooks/courier` | Phase 9 |
| Meta WhatsApp Cloud API | developers.facebook.com → your app → WhatsApp → Configuration → Webhook ⚑ | `https://<tunnel>/hooks/whatsapp` | Phase 10 |
| Cashfree (backup gateway) | Sandbox dashboard → Developers → Webhooks ⚑ | `https://<tunnel>/hooks/cashfree` | Phase 16 |

The Shiprocket URL avoids the word "shiprocket", which their dashboard is reported to reject in webhook URLs
(to confirm in Phase 9).

**Website URL for KYC forms** (Razorpay, Cashfree, Meta business verification): `https://shivajewel.pages.dev`,
with the policy pages under `/policies/…`, contact at `/contact` and grievance at `/grievance`. After part 10 it
becomes your real domain; update it in each dashboard then.

**Check:** `pnpm tunnel:up` prints a URL and "gate check passed"; opening `https://<tunnel>/hooks/ping` in a
browser shows `{"ok":true,…}`; opening `https://<tunnel>/app` shows "Not found".

---

## 6 · Sentry (errors)

Sentry tells us when the shop breaks (PRD §19). The free plan: 1 user, 5,000 errors a month.

1. **sentry.io** → **Get started** → sign up with the business Google account. Data location: **EU** (Germany;
   closer to India than the US region). Plan: **Developer (free)**.
2. **Settings** → **Account** → **Security** → turn on two-factor.
3. **Settings** → your organization → **Security & Privacy**: turn on **Data Scrubber** and **Use Default
   Scrubbers**, turn on **Prevent Storing of IP Addresses**. (The code already removes personal data before
   sending; this is a second net.)
4. **Projects** → **Create project** twice:
   - Platform **Node.js**, name `shiva-backend`, alert: "alert me on every new issue".
   - Platform **Next.js**, name `shiva-storefront`, same alert. Skip the wizard's "run this command" step: the
     code is already set up.
5. Each project → **Settings** → **Client Keys (DSN)** → copy the DSN (looks like
   `https://abc123…@o123….ingest.de.sentry.io/456…`) into Bitwarden.
6. **To try it on your computer** (optional): in the repo's `.env` put `SENTRY_DSN=<backend DSN>` and
   `SENTRY_ENABLED=true`, restart with `pnpm dev:up`, open `http://localhost:9000/health/ready` to check it
   still works. Then remove both lines again: on your computer it should normally stay off.
   For staging and production, Phase 2B puts the DSNs into the server settings with `APP_ENV`, and the git
   commit as the release.
7. Install the **Sentry app** on your phone (or keep email alerts on) so new errors reach you.

**Check:** two projects exist; the DSNs are in Bitwarden; IP storage is off.

---

## 7 · Telegram owner alerts

A private Telegram bot sends **you** short alerts: a payment webhook failed, a background job gave up, the
server is unhealthy (PRD AD-12, §19). Customers never see it. Free.

1. Install **Telegram** on your phone and sign in.
2. Search for **@BotFather** (blue tick) → **Start** → send `/newbot`.
   - Name: `Shiva Jewel Alerts`
   - Username: something ending in `bot`, e.g. `shivajewel_alerts_bot`
   - BotFather replies with a **token** like `1234567890:AA…`. It's a password: straight into Bitwarden.
3. Send `/setjoingroups` → pick your bot → **Disable** (nobody can add it to other groups).
4. Open your new bot (BotFather's message links to it) → press **Start** → send it any message, e.g. `hi`.
5. Find your **chat id**: on your computer, open this address in a browser, with your token in place of
   `<TOKEN>`:
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
   Look for `"chat":{"id":123456789` → that number is your chat id. (If the page shows `"result":[]`, send the
   bot another message and reload.) Close the tab afterwards: the address contains the token.
   *Optional:* to alert two people (owner and developer), make a Telegram group, add the bot, send a message in
   the group, and use the group's id (it starts with `-`).
6. In the repo's `.env` on your computer:
   ```
   TELEGRAM_BOT_TOKEN=<token from Bitwarden>
   TELEGRAM_CHAT_ID=<chat id>
   ```
7. Test:
   ```bash
   pnpm dev:up
   ```
   ```bash
   pnpm alert:test
   ```
   Your phone gets "🔵 INFO · Shiva Jewel (development) · Test alert: owner alerts work".

If the token ever leaks: BotFather → `/revoke` → pick the bot → put the new token in Bitwarden and `.env`.

**Check:** the test alert arrived. Alerts of the same problem are sent at most every 5 minutes (critical),
15 minutes (warning) or 60 minutes (info), with a count of the repeats held back.

---

## 8 · UptimeRobot (is the site up?)

UptimeRobot checks from outside every 5 minutes and tells you if the site is down (PRD §19: the monitor must
run outside our own server). Free plan: 5-minute checks (10 or 50 monitors; either is enough). It only makes sense once there is
something on the internet to check: **the Pages site now, the server after Phase 2B.**

**Business use is allowed.** The owner read uptimerobot.com/terms on 22 Dec 2026. Section 3 says "UptimeRobot is
available for any use, including commercial and business use" (added 26 May 2026, with a Fair Use Policy at
uptimerobot.com/terms-fair-use). Also: one account per person. The terms mention plans above "10, 50 or more
monitors", the owner's free account shows 50 monitors (22 Dec 2026); we need about 6 at launch.

1. **uptimerobot.com** → **Register for free** with the business email → turn on two-factor
   (**My Settings**).
2. **Alert contacts**: your email is added automatically. Add **Telegram** too (UptimeRobot's own Telegram
   integration; follow its on-screen steps) so downtime reaches your phone. ⚑
3. **Add New Monitor**, type **HTTP(s)**, interval **5 minutes**:

| Name | URL | When |
|---|---|---|
| Coming-soon site | `https://shivajewel.pages.dev/` | Now |
| Backend ready | `https://<api host>/health/ready` | Phase 2B (server) |
| Storefront | `https://<shop host>/api/health` | Phase 2B |
| Home page | `https://<shop host>/` | Phase 2B |
| A product page | `https://<shop host>/in/products/<a product>` | Phase 3 onwards |
| Checkout page | `https://<shop host>/in/checkout` | Phase 13 |

   For **Backend ready**, set "Keyword" monitoring: keyword `"status":"ok"`, alert when **not** found. The
   address answers 503 with the failing part (`database`, `redis` or `migrations`) when something is wrong.
4. Leave the public status page off for now.

**Check:** the coming-soon monitor shows "Up"; a test alert (**Alert contacts** → **Test**) reaches you.

---

## 9 · Final checks for Phase 2A

On your computer:
```bash
pnpm dev:up
```
```bash
curl -s http://localhost:9000/health/ready
```
Shows `{"status":"ok","checks":{"database":"ok","redis":"ok","migrations":"ok"}}`.
```bash
curl -s http://localhost:8000/api/health
```
Shows `{"status":"ok","service":"shiva-jewel-storefront",…}`.
```bash
pnpm email:test you@example.com
```
Arrives in Mailpit (http://localhost:8025), or in Gmail with the settings in `infra/email/README.md`.
```bash
pnpm alert:test
```
Arrives on Telegram.
```bash
pnpm tunnel:up
```
Prints the URL and "gate check passed"; then `pnpm tunnel:down`.

Online: the Pages site opens, and UptimeRobot shows it "Up".

---

## 10 · Connect the domain (do this last)

Owner decision (21 Dec 2026): the store is built and tested on your computer first; the domain is connected
as the **last step before launch** (or earlier only if a KYC reviewer insists on it). Nothing is
transferred: the domain stays registered at Hostinger; only its **nameservers** point at Cloudflare. Allow an
hour, plus up to 24 hours for the change to spread.

**10.1 Add the domain to Cloudflare**
1. Cloudflare home → **Add a domain** → type the domain → **Free** plan.
2. Cloudflare copies the existing DNS records. Compare them with Hostinger's DNS page and **keep any email
   records (MX, TXT)** exactly as they are.
3. Cloudflare shows two nameservers (`xxx.ns.cloudflare.com`). In **Hostinger** → Domains → your domain →
   **DNS / Nameservers** → **Change nameservers** → paste the two → save.
4. Wait for Cloudflare's email "your domain is active".

**10.2 SSL and security settings** (domain → each menu)
- **SSL/TLS** → Overview → **Full (strict)** (the server has its own certificate from Phase 2B).
- **SSL/TLS** → Edge Certificates → **Always Use HTTPS**: on · **Minimum TLS version**: 1.2 · **HSTS**: leave
  off until the site has run on HTTPS for a week, then turn on with 6 months, no preload.
- **Security** → Settings → **Bot Fight Mode**: **off** for now. It can block Razorpay, Shiprocket and Meta
  webhooks, and on the free plan a WAF rule can't make an exception for it. ⚑
- **DNSSEC**: turn on, then add the DS record at Hostinger if Cloudflare asks.

**10.3 DNS records** (orange cloud = through Cloudflare)

| Name | Type | Points to | Proxy | Purpose |
|---|---|---|---|---|
| `@` (the bare domain) | A | server IP (Phase 2B) | Orange | The shop. Until the server exists: CNAME to `shivajewel.pages.dev` (Pages → Custom domains does this for you) |
| `www` | CNAME | the bare domain | Orange | Redirected to the bare domain (rule below) |
| `api` | A | server IP | Orange | Backend and admin (Phase 2B) |
| `staging` | A | server IP | Orange | Staging, behind Cloudflare Access (Phase 2B) |
| `media` | — | R2 bucket `shiva-jewel-media` → Settings → **Custom domains** → `media.<domain>` | Orange | Product photos |
| `dev-api` | CNAME | created by the named tunnel (10.5) | Orange | Webhooks to your computer |
| Email records (MX, SPF, DKIM, DMARC) | — | as in `infra/email/README.md`, "Later · when the domain is connected" | **Grey (DNS only)** | Email must never go through the orange cloud |

**10.4 One address for the shop.** The bare domain (`shivajewel.in`, for example) is the main address.
**Rules** → **Redirect Rules** → **Create** → "Redirect from WWW to root" template → status **301**, keep the
path and query. Then every `www.` link lands on the same page without `www`.

**10.5 A fixed tunnel address for webhooks** (only if the server isn't live yet and you still test webhooks
on your computer): **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → Cloudflared → name
`shiva-dev` → copy the **tunnel token** into Bitwarden → **Public hostname**: `dev-api.<domain>` → service
`http://hooks-gate:8080`. Tell Claude to switch `pnpm tunnel:up` from the quick tunnel to this token (a small
change: the same `/hooks/`-only gate stays in front). Then put `https://dev-api.<domain>/hooks/…` in the test
dashboards once; it no longer changes.

**10.6 WAF rule so webhooks are never challenged.** **Security** → **WAF** → **Custom rules** → **Create**:
- Name: `Allow webhooks`
- When: Hostname **equals** `dev-api.<domain>` (later also `api.<domain>`) **and** URI Path **starts with**
  `/hooks/`
- Then: **Skip** → tick all remaining custom rules, **Rate limiting rules** and **Managed rules** (whatever
  your plan offers) ⚑ · Place it **first**.
The webhook code checks every signature itself (CLAUDE.md rules 3 and 4); this rule only stops Cloudflare
from showing a "are you human" page to Razorpay's servers.

**10.7 Move everything to the domain**
- Pages → project → **Custom domains** → add the bare domain (only if the server isn't live yet). Change
  `siteUrl` in `content/site.json` to `https://<domain>` (remove `[DUMMY]`).
- Turnstile widget → add the domain to its hostnames.
- Razorpay, Cashfree, Meta: change the website address to the domain.
- Sentry: nothing to change. UptimeRobot: change the coming-soon monitor to the domain.
- Email: follow `infra/email/README.md`, "Later · when the domain is connected" (sending address, SPF, DKIM,
  DMARC starting at `p=none`).

**Check:** `https://<domain>` opens with a padlock; `https://www.<domain>/contact` redirects to
`https://<domain>/contact`; `https://<domain>/hooks/ping` (or `dev-api.`) answers `{"ok":true,…}`; SSL Labs
(ssllabs.com/ssltest) gives A or better.
