# Runbook 12: an invoice, a credit note or its PDF is missing

**For:** the owner. **Time:** 5 minutes. **Goal:** every sale has its invoice before the parcel leaves.

## You notice it when
One of these comes by Telegram:

| Message | What it means | How urgent |
|---|---|---|
| "An order has no invoice yet" | The order is paid and safe, but the shop couldn't write its invoice. It can't be packed | Today, before packing |
| "A credit note could not be written" | The money is on its way back; only the paper is missing | This week, before the end of the month |
| "The PDF of an invoice could not be made" | The invoice is saved with all amounts; only the file is missing | This week |

The shop tries again by itself. If no new message comes, look at the order: is the invoice there now? Then you are done.

## An order has no invoice
The message says why:

- **"The buyer's name or address is missing"** or **"has no delivery address"**: open the order in admin and complete name and address. The invoice comes within a minute.
- **"The GSTIN in the shop's settings is from another state"**: admin → Shop settings → GST invoices. Correct the GSTIN.
- **"The state that the parcel goes to isn't known"**, **"don't fit together"**, **"isn't the sum of the lines"** or anything else: don't change anything. Tell Claude: "Runbook 12, order …, the message says …".

Never write an invoice by hand for an order of the website. It would have a number outside the shop's series.

## A credit note could not be written
Tell Claude with the text of the message. The customer has no disadvantage. Has the month ended meanwhile, tell the accountant that one is still missing.

## The PDF could not be made
Mostly the storage (Cloudflare R2) doesn't answer. Look at https://www.cloudflarestatus.com. When it works again, the shop makes the missing files by itself, after 6 hours at the latest.

## An invoice has a mistake in it
It can't be changed, and that is right: the law wants it so. Wrong name or address: ask your CA; mostly a note to the customer is enough. Wrong amounts: tell Claude at once, because other invoices may have the same mistake.
