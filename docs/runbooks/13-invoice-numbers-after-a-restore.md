# Runbook 13: invoice numbers after a backup was brought back

**For:** the owner, together with Claude. **Time:** 15 minutes. **Goal:** no invoice number is given twice.

**Not tried on a real server yet.** There is no server and no backup so far (Phase 2B). The first restore drill (Task 2B.5) tries this too.

## When
Only after the shop's database was replaced by a backup. In every other case the shop counts by itself, and nobody touches the counter.

## Why
A backup is a little older than the moment when things broke. Say the backup ends at invoice 000120, and three more were made after it. Three customers hold 000121 to 000123, but the shop doesn't know that and would give these numbers to the next three orders.

## Before the shop starts again
The backend must still be stopped: as soon as it runs, it writes invoices.

1. **Find the last number that is out.** Look at the newest invoice that you, the accountant or a customer has. Do the same for credit notes (they begin with `CN/`).
2. **Not sure? Take a number that is certainly higher.** Count the payments in Razorpay's dashboard since the backup, add the cash orders that you remember, and add 20. A gap can be explained to the accountant. The same number on two invoices can't.
3. Tell Claude: "Runbook 13. The last invoice is SJ/26-27/000123, the last credit note is CN/26-27/000004." Claude runs this command, which only raises the counter and never lowers it:

   ```
   pnpm invoices:continue SJ/26-27/000123 CN/26-27/000004
   ```

   It says how many numbers are left out. Write that down.
4. Now start the shop.

## Afterwards
- **Payments that came after the backup:** the shop asks Razorpay every 15 minutes. Had the customer opened the payment before the backup, the order comes back by itself, with a **new** invoice number. That customer then has two invoices for one purchase: send the new one, and ask your accountant what happens with the old one.
  Had the customer opened it later, the shop doesn't know the order any more. It tells you by Telegram that money came without an order; go on with runbook 4.
- **Cash orders after the backup are gone,** and nothing in the shop knows them. Look for messages and calls of customers from that time.
- **Tell the accountant:** which numbers are missing and why. The sheet "documents-issued" of that month (admin → GST invoices) counts them in the column "Missing".
