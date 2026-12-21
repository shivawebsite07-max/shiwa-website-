# Appendix F · Runbooks: what to do when things break

> Search copy of PRD v2.1 (20 Dec 2026), starting on page 73 of `PRD-v2.1.pdf`.
> The PDF is the source of truth. If this copy and the PDF differ, the PDF wins.

Short, calm instructions for bad days. Print them and keep them in the shop. The owner handles the business steps; the developer handles the technical ones. In every case, write down what happened and when.

- 1 · Payments not working (Razorpay down) Signs: payment-failure alert; customers say UPI or cards fail. Check Razorpay's status page and the dashboard. If confirmed: hide online payment with the switch (AD-22) and show a short banner. COD within limits keeps working. P2: switch to Cashfree instead. After: reconciliation catches late payments; check the exceptions dashboard.
- 2 · Website down Signs: uptime alert; error spike in Sentry. Check Cloudflare's status, then the server: which containers are running, and their logs. Restart the failed container. If the disk is full, see runbook 8. If the server doesn't respond, reboot it from hPanel. If it's lost, restore (runbook 7). Down more than 30 minutes: post on Instagram and WhatsApp.
- 3 · Suspicious orders Signs: many orders from one phone, address or IP; a high-value first COD order; an OTP spike. Orders wait in the review queue (AD-17). Call or WhatsApp the customer. Fake: cancel and block the phone and address. OTP fraud: lower OTP caps, block the source in Cloudflare, check OTP message spending.
- 4 · Money taken, but no order Signs: a customer sends a UTR; reconciliation shows a mismatch. Find the payment in Razorpay by phone or UTR, then in the webhook log. Stock available: create the order with the reconciliation tool, never by editing the database. Otherwise: refund automatically. Message the customer within 1 hour. The developer finds the cause.
- 5 · Refund failed Signs: "refund failed" event; exceptions dashboard. Read the reason (closed account, bank error). Retry with the same idempotency key, never as a new refund. Still failing: ask the customer for another UPI ID or bank account (checked first), or offer store credit. The ledger records every attempt.
- 6 · Data breach suspected Signs: an unknown admin login, odd audit-log entries, customer data seen elsewhere. Contain: take admin offline with Access, rotate keys and passwords, end sessions, block IPs. Keep the logs; don't wipe the server. CERT-In report within 6 hours. DPDP: tell affected customers and the Board without delay, with a detailed report within 72 hours. Call the developer and a lawyer.
- 7 · Restore, or move to a new server When: server lost, database damaged, or a bad mass change. Create a new VPS (or use staging for now) and run the setup scripts. Restore to the chosen minute, just before the problem. Check orders against Razorpay; point Cloudflare at the new server; reconcile payments from the gap. Record how long it took. A move to a bigger setup uses the same steps, planned for a quiet night.
- 8 · Disk nearly full Signs: disk alert at 80%. Remove old Docker images; check that log rotation works. Check database archiving: a failing backup lets change logs pile up. Never delete database files by hand. If growth is real, upgrade the plan.

> **End of document**
>
> Shiva Jewel · E-commerce Website PRD · Version 2.1 (lean-launch edition) · 20 December 2026. Update the version number and date whenever decisions in section 28 change the plan, so everyone always works from the same copy.
