# How the shop works out a price

For the owner and the CA. Built in Task 5.6 (`apps/backend/src/checkout/price-order.ts`). The three examples below are also
automatic tests, so this page and the shop can't drift apart. Why it works this way: `docs/adr/0023-one-correct-total.md`.

## The formula

> **Total = pieces − coupon − saving for paying online + delivery + gift wrap + cash on delivery fee**

| Part | How it is worked out | Where you change it |
|---|---|---|
| Pieces | Price now × quantity. A sale price counts while the sale runs | Products, price lists |
| Coupon | One per order, only on the pieces it is for | Promotions → Coupons |
| Saving for paying online | ₹50 now. On what is left after the coupon, only for online payment. At least ₹1 always stays to pay | Shop settings |
| Delivery | ₹79, free from ₹999. The ₹999 is checked **after** the coupon and **before** the online saving | Shop settings |
| Gift wrap | One price per order, only if the customer adds it. Not offered until you set a price. Doesn't count for free delivery | Shop settings |
| Cash on delivery fee | ₹49 now, only for cash on delivery | Shop settings |

**All prices include GST.** GST is never added on top. It is the part of each amount that goes to the government:

> **GST = amount really paid for the line × rate ÷ (100 + rate)**, rounded to the nearest paisa, once per line

- "Really paid" means after the coupon and after the online saving. The saving is shared over the pieces in proportion to
  their price; paise that are left over go to the lines that lost most by rounding.
- Delivery, gift wrap and the COD fee are lines of their own with their own rate and code.
- **Delhi** (where the shop is): half CGST, half SGST. **Every other state:** all of it is IGST.

**The limits** (cash on delivery up to its limit, PAN above ₹2,00,000) look at pieces − coupon + delivery + gift wrap: without
the online saving and the COD fee, so that the way of paying doesn't change what is allowed.

## Example 1: two kinds of pieces, a 10% coupon, paid online, to Delhi

| | Price | Coupon 10% | Online saving | Paid | GST 3% inside |
|---|---:|---:|---:|---:|---:|
| 1 necklace | ₹1,500.00 | −₹150.00 | −₹26.79 | ₹1,323.21 | ₹38.54 |
| 2 bangles, ₹650 each | ₹1,300.00 | −₹130.00 | −₹23.21 | ₹1,146.79 | ₹33.40 |
| Delivery (₹2,520 is above ₹999) | free | | | ₹0.00 | ₹0.00 |
| **Total** | **₹2,800.00** | **−₹280.00** | **−₹50.00** | **₹2,470.00** | **₹71.94** |

₹1,323.21 × 3 ÷ 103 = ₹38.54. Delhi, so ₹71.94 = CGST ₹35.97 + SGST ₹35.97.

## Example 2: a small order, cash on delivery, to Mumbai

| | Paid | GST 3% inside |
|---|---:|---:|
| 1 pair of earrings | ₹499.00 | ₹14.53 |
| Delivery (below ₹999) | ₹79.00 | ₹2.30 |
| Cash on delivery fee | ₹49.00 | ₹1.43 |
| **Total** | **₹627.00** | **₹18.26** |

Another state, so all ₹18.26 is IGST. No online saving, because it is paid in cash.

## Example 3: ₹200 coupon for necklaces only, a purse with 18% GST, gift wrap, paid online, to Jaipur

The ₹49 for gift wrap is only an example. You haven't set a price yet.

| | Price | Coupon | Online saving | Paid | GST inside |
|---|---:|---:|---:|---:|---:|
| 1 necklace (3%) | ₹899.00 | −₹200.00 | −₹31.80 | ₹667.20 | ₹19.43 |
| 1 purse (18%) | ₹400.00 | | −₹18.20 | ₹381.80 | ₹58.24 |
| Delivery (₹1,099 is above ₹999) | free | | | ₹0.00 | ₹0.00 |
| Gift wrap (3%) | ₹49.00 | | | ₹49.00 | ₹1.43 |
| **Total** | **₹1,348.00** | **−₹200.00** | **−₹50.00** | **₹1,098.00** | **₹79.10** |

Another state, so all ₹79.10 is IGST.

## For the CA to confirm

These are open questions, not decisions (`docs/decisions.md`, Q4 and Q13):
1. Delivery, gift wrap and the COD fee use the same 3% as the jewellery.
2. GST is rounded to the paisa once per line, not once per invoice.
3. If the GST of a line in Delhi is an odd number of paise, CGST gets the extra paisa.
4. The online saving reduces the taxable value of each piece in proportion. It is shown before paying, like the coupon.

## What the customer sees when something changes

The shop works out the total again every time, from the database. If a price, the stock or a coupon changed, the customer sees
what changed and the new total **before** paying. A payment starts only for the total that the customer has seen. A total sent
by the browser is never used, and the attempt is noted.
