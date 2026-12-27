# Runbook 6: Money back for a cash order

**For:** the owner. **Time:** 5 minutes. **Goal:** the right person gets the money once, and their account details disappear afterwards.

## You notice it when
- Telegram says "Please send ₹… back to a customer who paid in cash", or
- the morning list has a part "Cash orders: please send the money by UPI or bank transfer".

Did the customer choose store credit? Then there is nothing to do: they have it already.

## Step 1: Compare the name
Open the account of the refund (`GET /admin/refund-requests/:id/account`; the page comes in Phase 11, until then ask Claude or the developer). Every look is noted.
Is the name on the account the name of the buyer, or clearly of their family? If in doubt, call the number **on the order**, not a number from a message.

- It fits: "Name matches" (`…/account/check` with `matches: true`). From now on the customer can't change the account.
- It doesn't: `matches: false`. The account is deleted, and the customer must enter another one. Tell them why.

## Step 2: Send the money
By UPI or bank transfer from the shop's account, exactly the amount of the refund. Copy the account from the page; don't type it.

**Wait until your bank shows the transfer as done.** "Pending" isn't done: such a transfer can come back.

## Step 3: Enter the bank's number
The UTR (UPI: "UPI Ref No."), 8 to 30 letters and digits: `…/paid-out`. The shop then writes the payment into its books, deletes the account and tells the customer.

"This number was entered for another refund": you have copied the wrong number, or this refund was paid already. Look in your bank before you send anything again.

## The transfer came back after step 3
The shop can't undo this step. Ask the customer for the reason first (wrong account, closed account), and ask Claude or the developer: the row in the books needs a second one the other way.

## Never
- Never ask for an account number by WhatsApp, phone or email, and never write one down. The customer enters it in the shop's own form.
- Never pay more or less than the refund says. If the amount is wrong, refuse the refund with the reason and ask for a new one.
