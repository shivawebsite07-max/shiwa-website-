# Email setup (Task 2A.3)

**For:** the owner. **Time:** about 15 minutes. **Cost:** ₹0.
**Decision (21 Dec 2026):** emails go out through **Gmail SMTP** for now, from a Gmail address. The shop's own
domain is connected only at the end (see "Later" below). PRD §8 recommends a sending service such as Resend;
moving to one later is only a settings change, because the code speaks plain SMTP.

Login codes (OTP) are sent on **WhatsApp**, not email (decision 24). Email is for order and account emails.

---

## What you get, and the limits

| | Gmail (free account) |
|---|---|
| Emails a day | About **500** in any 24 hours (Google's limit; one email to 3 people counts as 3) |
| What happens above it | Gmail stops sending for up to 24 hours (error `550 5.4.5 Daily sending quota exceeded`) |
| "From" address | The Gmail address itself (for example `Shiva Jewel <shivajewel.orders@gmail.com>`) |
| SPF / DKIM / DMARC | Pass automatically: Gmail signs its own mail |

500 a day is far more than launch needs (the PRD's Resend plan allowed 100 a day). Google can change these
limits; check Google's "Gmail sending limits" help page once a year.

> **Use a separate Gmail account for the shop**, not your personal one. If its password is ever leaked, only
> the shop's email is affected, and you can hand it to a staff member later.

---

## Part 1 · Create the app password (one time)

Google no longer lets programs log in with your normal password. You create an **app password**: a
16-letter password that works only for sending email and can be cancelled any time.

- [ ] 1. Sign in to the shop's Gmail account in a browser.
- [ ] 2. Open **myaccount.google.com → Security**.
- [ ] 3. Under "How you sign in to Google", turn on **2-Step Verification** (Google requires it for app
  passwords). Follow Google's steps with your phone.
- [ ] 4. Open **myaccount.google.com/apppasswords** (or search "App passwords" in the account page's search box).
- [ ] 5. Type the name `Shiva Jewel store (laptop)` and click **Create**.
- [ ] 6. Google shows 16 letters in four groups (for example `abcd efgh ijkl mnop`). **Copy them now**: Google
  shows them only once.
- [ ] 7. Save them in **Bitwarden** as a new login item: name `Gmail SMTP app password (laptop)`, username = the
  Gmail address, password = the 16 letters.

If you change the Google account's password later, Google cancels every app password. Make a new one and
update `.env` and Bitwarden.

## Part 2 · Put the settings in `.env` (your computer only)

Open the file `.env` in the project folder (it is never sent to GitHub) and change these lines:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=shivajewel.orders@gmail.com
SMTP_PASSWORD=abcd efgh ijkl mnop
EMAIL_FROM=Shiva Jewel <shivajewel.orders@gmail.com>
```

- Use your own Gmail address and the 16 letters from Part 1. The spaces in the password don't matter.
- `EMAIL_FROM` must use **the same Gmail address**. Gmail replaces any other address.
- To go back to the safe local mode (emails only in Mailpit), put back `SMTP_HOST=mailpit`, `SMTP_PORT=1025`,
  `SMTP_SECURE=false` and empty `SMTP_USER=` / `SMTP_PASSWORD=`.

Then restart the backend so it reads the new settings:

```bash
pnpm dev:up
```

## Part 3 · Send a test email

```bash
pnpm email:test your.own.address@gmail.com
```

- [ ] The command ends with `Test email sent to yo***@gmail.com through smtp.gmail.com:465`.
- [ ] The email "Shiva Jewel: test email" arrives (check Spam the first time; if it's there, click "Not spam").

Before you change any settings, the same command sends to Mailpit instead: open http://localhost:8025 to see it.

## Part 4 · Check that SPF, DKIM and DMARC pass

In Gmail (on a computer), open the test email → the **⋮** menu at the top right → **Show original**.
The top of the page shows a small table:

- [ ] **SPF:** `PASS` with IP …
- [ ] **DKIM:** `'PASS' with domain gmail.com`
- [ ] **DMARC:** `'PASS'`

If any line says FAIL, `EMAIL_FROM` probably uses a different address from `SMTP_USER`: make them the same.

## If something goes wrong

| Message | What it means | Fix |
|---|---|---|
| `534-5.7.9 Application-specific password required` | Gmail wants an app password | Part 1, then put the 16 letters in `SMTP_PASSWORD` |
| `535-5.7.8 Username and Password not accepted` | Wrong address or app password, or the password was cancelled | Check `SMTP_USER`; make a new app password |
| `SMTP_HOST smtp.gmail.com needs SMTP_USER and SMTP_PASSWORD` | A setting is empty | Fill both in `.env` |
| `550 5.4.5 Daily sending quota exceeded` | More than about 500 emails in 24 hours | Wait; if it happens often, move to a sending service ("Later") |
| Timeout / connection refused | A firewall or antivirus blocks port 465 | Try `SMTP_PORT=587` and `SMTP_SECURE=false` (the code then insists on STARTTLS encryption) |

The code refuses to send to any server outside your computer without a login and encryption, and never prints
the password. Email addresses are shown masked (`yo***@gmail.com`).

---

## Later · When the domain is connected (the last step before launch)

Do this together with "Connect the domain" in `infra/cloudflare/README-2A.md`. Until then, nothing here is needed.

Sending order emails **from the shop's own domain** (for example `orders@<domain>`) needs a sending service.
Gmail SMTP from a free account can't do it: Gmail would send `orders@<domain>` without the domain's DKIM
signature, and DMARC would fail. Options at that time (check their current free plans then):

| Option | Free plan (as of Dec 2026, recheck) | Notes |
|---|---|---|
| Resend | 3,000 emails a month, 100 a day, 1 domain | PRD's first choice |
| Brevo | 300 emails a day | PRD's second choice |
| Google Workspace | Paid, per user | Gives `orders@<domain>` mailboxes too |

Plan for that day (the code needs only new `SMTP_*` and `EMAIL_FROM` values):

1. **Sending subdomain.** Verify a subdomain such as `mail.<domain>` in the service, not the main domain, so the
   reputation of shop emails stays separate from staff mailboxes and later marketing emails.
2. **The service's DNS records** (DKIM, and its SPF/return-path record on the subdomain) go into Cloudflare
   DNS as **DNS only (grey cloud)**, never proxied.
3. **SPF on the main domain** lists only who sends as `@<domain>`: Hostinger's mailboxes. With a sending
   subdomain, the service's SPF lives on the subdomain, so the main record stays short:
   `v=spf1 include:<Hostinger's include, from hPanel → Emails → DNS> ~all`. Count lookups with any SPF checker:
   it must stay at 10 or fewer (this record uses about 2–4).
4. **DMARC:** add a TXT record at `_dmarc.<domain>`: `v=DMARC1; p=none; rua=mailto:<a mailbox you read>`.
   Read the daily reports for a week. When they show only your own senders passing, change `p=none` to
   `p=quarantine` (the reminder is in PROGRESS.md).
5. **Staff mailboxes (orders@, support@) on Hostinger** must keep working after the nameserver move: before
   the move, copy every MX, SPF, DKIM and autodiscover record from Hostinger (Part 1 of "Connect the domain"),
   then check after the move:

   ```bash
   dig +short MX <domain>
   ```
   It must show the same Hostinger mail servers as before. Then send an email from your phone to
   `support@<domain>` and reply to it.
