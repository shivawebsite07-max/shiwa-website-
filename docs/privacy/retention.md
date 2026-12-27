# How long the shop keeps data

For the owner. The shop does this by itself every night at 3:20. You don't have to do anything, except where it says so. The privacy notice (`content/policies/privacy.md`) promises the same times to customers. Technical
reasons: `docs/adr/0042-retention.md`.

## What goes by itself

| Data | How long | Name in the log |
|---|---|---|
| Login codes; logins that have ended | 2 days; 30 days | `logins` |
| Traces against too many orders from one phone or connection; PANs of carts that were never ordered | 2 days; 7 days | `order_checks` |
| Address and email of a payment that was started and not finished | 7 days | `checkout_holds` |
| Coupons in carts that were never ordered | 30 days | `cart_coupons` |
| Text of gift cards in carts that were never ordered | 30 days | `cart_extras` |
| The wish to pay a cart with store credit | 30 days | `cart_store_credit` |
| **Carts of visitors without an account:** name, address, phone and email. The pieces stay, so you still see what people left behind | 90 days after the last change | `guest_carts` |
| Carts that the shop made for a replacement and then lost, for example when the server stopped | 1 day | `lost_replacements` |
| Cookie choices of visitors without a login. After that the banner asks again | 12 months | `visitor_choices` |
| What was searched for (without names) | 1 year | `search_log` |
| List of messages to customers | 1 year | `message_log` |
| Messages from Razorpay (numbers and amounts, no names) | 1 year | `payment_events` |
| Results of the regular checks (numbers only) | 1 year | `reconciliation_runs` |
| **Photos and videos** of returns, and of our packing | 6 months after the return or the order is closed. Longer while a bank disputes the payment | `return_media` |
| Photos that were uploaded but never sent | 1 day | `unused_uploads` |
| **UPI ID or bank account** for refunds of cash orders | Deleted the moment the refund is paid; looked at again every night | `cod_bank_details` |
| Guest orders of somebody who had their data deleted while the parcel was on its way | As soon as the order is closed | `guest_orders_after_deletion` |

## What stays until you decide

| Data | How long | Name in the log |
|---|---|---|
| **Invoices, credit notes and their PDFs,** the orders behind them, and PANs of orders above ₹2 lakh | 72 months from the day on which the year's GST return is due. For April 2026 to March 2027 that is until **31 December 2033** | `invoices` |

After that day the shop tells you on Telegram, on the 1st of every month. **It never deletes an invoice by itself**, and the database refuses it too. When the message comes:

1. Ask your CA whether anything of that year is still needed: a GST audit, an appeal or an income-tax case makes the time longer.
2. If not, tell Claude: "Delete the invoices of 26-27, my CA agrees". That is a small program of its own, which is checked and tried on a copy first.

A CA still has to confirm the 72 months (`docs/later.md`, Task 14.4).

## Logs of the server

| Data | How long | Name in the log |
|---|---|---|
| What the programs of the shop write down. Names, codes and addresses are left out, phone numbers are masked | 1 year (at least 368 days) | `application_logs` |

The law asks for one year (DPDP Rules 2025) and 180 days (CERT-In). The server's own log program (journald) keeps the time and deletes: `infra/server/journald-shiva-jewel.conf`, installed in Task 2B.2. On your computer Docker keeps the logs, only until
the shop is wiped.

## What stays for good

- Customers' accounts, until they press **Delete my account and data**. Then everything goes at once, except invoices and credit notes with the name and address on them, because the law wants that.
- Which consent a customer gave and took back, without internet address, as proof.
- The list of deletions and of these nightly runs: numbers only.
- The money ledger and who changed what in the admin: no names of customers.

Backups keep what was deleted for up to 30 days, copies of a month's end for 12 months. After a backup is brought back, the deletions since then must be done again (runbook in Task 14.4).

## Is it working?

Every run is noted with how many rows went, never whose. If one fails, you get the Telegram message "Old data could not be deleted", and it is tried again the next night. Once in three months ask Claude: "Show me the runs of the deletion rules of the
last week". That is this question to the database:

```sql
select created_at, details from privacy_event where event = 'retention_run' and created_at > now() - interval '7 days' order by position;
```
