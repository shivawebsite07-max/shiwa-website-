# WhatsApp message templates: ready to submit in Meta WhatsApp Manager

**Status:** DRAFT v0.1 · 21 Dec 2026 · PRD v2.1 §14.14, §20 (WhatsApp policies), Flow C, TR-03, OP-05
**Submit:** in **week 2** (PRD §14.14), so approval doesn't delay launch. Utility templates are usually approved within minutes to a day. Rejected ones can be edited and resubmitted.

## Before you submit: how to read this file

- **Variables** are numbered `{{1}}`, `{{2}}`… in the order Meta shows them. Meta requires a **sample value** for every variable, given below each template.
- **URL buttons** use a fixed base address plus a **dynamic suffix** `{{1}}` at the end. Our store fills in a short, signed code for the order, never the phone number or address. Replace `{DOMAIN}` with your real domain before submitting.
- **Quick-reply buttons** come back to our store as a button reply. The store attaches a signed payload to each button when it sends the message, so nobody can confirm or cancel someone else's order.
- **Languages:** submit English (`en`) first for all templates. Hindi (`hi`, Devanagari) variants are given for the five messages customers read most. Each language is added to the **same template name** in WhatsApp Manager. **Hinglish (Hindi in Roman letters):** Meta checks that the text matches the declared language. If you want Hinglish, submit it as a separate template name (for example `sj_cod_confirm_hinglish`) under English and expect possible rejection. Use English + Hindi at launch.
- **Categories** follow Meta's rules: **Authentication** for login codes only; **Utility** for messages about a specific order the customer placed, with no promotion; **Marketing** for anything that promotes, recovers a sale or asks for engagement. Meta can re-categorise a template that's submitted in the wrong category, and marketing messages cost more (PRD §9: about ₹0.86 vs ₹0.12).
- Nothing below is marketing in disguise. Don't add offers, discounts or "shop now" lines to the utility templates.

## Summary

| # | Template name | Category | Buttons | Phase |
|---|---|---|---|---|
| 1 | `sj_login_otp` | AUTHENTICATION | Copy code | P1 (needed for Phase 10; owner, 22 Dec 2026) |
| 2 | `sj_order_confirmed` | UTILITY | URL: view order | P1 |
| 3 | `sj_cod_confirm` | UTILITY | Quick reply: Confirm order · Cancel order | P1 |
| 4 | `sj_payment_pending` | UTILITY | URL: complete payment | P1 |
| 5 | `sj_order_shipped` | UTILITY | URL: track order | P1 |
| 6 | `sj_out_for_delivery` | UTILITY | URL: track order | P1 |
| 7 | `sj_order_delivered` | UTILITY | URL: order details | P1 |
| 8 | `sj_delivery_failed` | UTILITY | Quick reply: Deliver again · Change address · Cancel order | P1 |
| 9 | `sj_order_cancelled` | UTILITY | URL: order details | P1 |
| 10 | `sj_refund_processed` | UTILITY | URL: order details | P1 |
| 11 | `sj_return_request_received` | UTILITY | URL: return status | P1 |
| 12 | `sj_return_approved` | UTILITY | URL: return status | P1 |
| 13 | `sj_return_result` | UTILITY | URL: return status | P1 |
| 14 | `sj_abandoned_cart` | MARKETING | URL: view cart | P2 |
| 15 | `sj_review_request` | MARKETING | URL: write review | P2 |
| 16 | `sj_back_in_stock` | MARKETING | URL: view product | P2 |
| 17 | `sj_account_deleted` | UTILITY | None | P1 |
| 18 | `sj_account_not_deleted` | UTILITY | None | P1 |
| 19 | `sj_contact_changed` | UTILITY | None | P1 |
| 20 | `sj_payment_returned` | UTILITY | None | P1 |

"Return update" from PRD §14.14 is split into three templates (11–13). A single template whose whole message is a variable tends to be rejected.

---

## 1 · `sj_login_otp` (AUTHENTICATION)

Authentication templates use **Meta's fixed text**. You don't write the body; you only switch options on.

| Field | Value |
|---|---|
| Category | Authentication |
| Languages | en, hi |
| Code delivery | **Copy code** button. Button text: "Copy code" |
| Body (fixed by Meta) | `{{1}} is your verification code.` |
| Security recommendation | **On**, which adds "For your security, do not share this code." |
| Expiration warning | **On**, set to **5 minutes** (matches PRD §12: OTP valid for 5 minutes). Fixed text at Meta: when the owner changes "A code works for" in admin (Login codes), change it here too |
| Sample | `{{1}}` = `482913` |

**Notes:**

- **One-tap autofill and zero-tap only work inside native Android apps**, not on websites. Our site uses the copy-code button, and the code field on the website has `autocomplete="one-time-code"` so phones can suggest it.
- Authentication templates can't contain URLs, media or emojis.
- Our store still enforces its own limits (3 codes per 10 minutes per number, Turnstile, daily cap) regardless of Meta.

---

## 2 · `sj_order_confirmed` (UTILITY)

| Field | Value |
|---|---|
| Header (text) | `Order confirmed` |
| Body | `Hi {{1}}, thank you for your order {{2}} with Shiva Jewel. Amount paid: ₹{{3}}. Expected delivery: {{4}}. We will send you a message when your order is shipped.` |
| Footer | `Shiva Jewel, Najafgarh, New Delhi` |
| Button | URL · "View order" · `https://{DOMAIN}/o/{{1}}` |

Samples: `{{1}}` Priya · `{{2}}` SJ10482 · `{{3}}` 2,449 · `{{4}}` Tue, 23 Dec · button `{{1}}` k7Qm2xPz

**Hindi (`hi`) body:** `नमस्ते {{1}}, Shiva Jewel से ऑर्डर {{2}} करने के लिए धन्यवाद। भुगतान की गई राशि: ₹{{3}}। अनुमानित डिलीवरी: {{4}}। ऑर्डर भेजे जाने पर हम आपको संदेश भेजेंगे।`
Hindi header: `ऑर्डर कन्फ़र्म हुआ` · button: "ऑर्डर देखें"

---

## 3 · `sj_cod_confirm` (UTILITY)

| Field | Value |
|---|---|
| Header (text) | `Please confirm your order` |
| Body | `Hi {{1}}, you placed a cash on delivery order {{2}} for ₹{{3}} with Shiva Jewel. Please confirm it so we can pack and ship it. If you did not place this order, tap Cancel order.` |
| Footer | `Unconfirmed orders are cancelled after 24 hours` |
| Buttons | Quick reply · "Confirm order" · Quick reply · "Cancel order" |

Samples: `{{1}}` Rahul · `{{2}}` SJ10483 · `{{3}}` 1,849

**Hindi (`hi`) body:** `नमस्ते {{1}}, आपने Shiva Jewel पर ₹{{3}} का कैश ऑन डिलीवरी ऑर्डर {{2}} किया है। कृपया इसे कन्फ़र्म करें ताकि हम इसे पैक करके भेज सकें। अगर यह ऑर्डर आपने नहीं किया है, तो "ऑर्डर कैंसल करें" दबाएँ।`
Hindi buttons: "ऑर्डर कन्फ़र्म करें" · "ऑर्डर कैंसल करें" · footer: `24 घंटे में कन्फ़र्म न होने पर ऑर्डर कैंसल हो जाएगा`

**Note:** the "24 hours" in the footer is fixed text. If you change the auto-cancel setting, edit and resubmit this template. The PRD's optional "switch to UPI and save" offer is promotional, so it **must not** go in this template. If you want it later, send it as a separate marketing template.

---

## 4 · `sj_payment_pending` (UTILITY)

Sent **once**, 15 minutes after a payment didn't complete, and **only if the items are still in stock** (CO-10).

| Field | Value |
|---|---|
| Header (text) | `Payment not completed` |
| Body | `Hi {{1}}, your payment of ₹{{2}} to Shiva Jewel was not completed, so there is no order yet. You can complete the payment until {{3}} using the button below.` |
| Footer | `If money was deducted, it will be refunded automatically` |
| Button | URL · "Complete payment" · `https://{DOMAIN}/pay/{{1}}` |

Samples: `{{1}}` Anjali · `{{2}}` 1,299 · `{{3}}` 9:42 pm · button `{{1}}` p3Lr8sQa

There is no order number yet: an order gets its number once it is paid (ADR 0028). The secret part of our own link comes after a `#`, which Meta's button may not allow: decide in Task 10.1.

---

## 5 · `sj_order_shipped` (UTILITY)

| Field | Value |
|---|---|
| Header (text) | `Your order is on its way` |
| Body | `Hi {{1}}, your Shiva Jewel order {{2}} has been shipped with {{3}}. Tracking number: {{4}}. Expected delivery: {{5}}.` |
| Footer | `Please record a video when opening your parcel` |
| Button | URL · "Track order" · `https://{DOMAIN}/t/{{1}}` |

Samples: `{{1}}` Priya · `{{2}}` SJ10482 · `{{3}}` Delhivery · `{{4}}` 1234567890 · `{{5}}` Tue, 23 Dec · button `{{1}}` k7Qm2xPz

**Hindi (`hi`) body:** `नमस्ते {{1}}, आपका Shiva Jewel ऑर्डर {{2}} {{3}} से भेज दिया गया है। ट्रैकिंग नंबर: {{4}}। अनुमानित डिलीवरी: {{5}}।`
Hindi header: `आपका ऑर्डर भेज दिया गया है` · button: "ऑर्डर ट्रैक करें"

---

## 6 · `sj_out_for_delivery` (UTILITY)

| Field | Value |
|---|---|
| Body | `Hi {{1}}, your Shiva Jewel order {{2}} is out for delivery today. Please keep your phone reachable. Amount to pay on delivery: ₹{{3}}.` |
| Footer | `Shiva Jewel` |
| Button | URL · "Track order" · `https://{DOMAIN}/t/{{1}}` |

Samples: `{{1}}` Rahul · `{{2}}` SJ10483 · `{{3}}` 0 (prepaid) or 1,849 (COD)

**Note:** for prepaid orders the store sends `0`. If you'd rather not show "₹0", submit a second template `sj_out_for_delivery_prepaid` without the amount sentence.

---

## 7 · `sj_order_delivered` (UTILITY)

| Field | Value |
|---|---|
| Body | `Hi {{1}}, your Shiva Jewel order {{2}} has been delivered. If anything is damaged or wrong, please tell us within 48 hours from your order page. Exchanges are available within 7 days of delivery as per our returns policy.` |
| Footer | `Shiva Jewel` |
| Button | URL · "Order details" · `https://{DOMAIN}/o/{{1}}` |

Samples: `{{1}}` Priya · `{{2}}` SJ10482

**Hindi (`hi`) body:** `नमस्ते {{1}}, आपका Shiva Jewel ऑर्डर {{2}} डिलीवर हो गया है। अगर कुछ टूटा हुआ या गलत है, तो कृपया 48 घंटे के अंदर अपने ऑर्डर पेज से हमें बताएँ। हमारी रिटर्न पॉलिसी के अनुसार डिलीवरी के 7 दिनों के अंदर एक्सचेंज उपलब्ध है।`

**Note:** the 48 hours and 7 days are fixed text. Resubmit the template if the settings change.

---

## 8 · `sj_delivery_failed` (UTILITY)

| Field | Value |
|---|---|
| Header (text) | `Delivery attempt failed` |
| Body | `Hi {{1}}, the courier could not deliver your Shiva Jewel order {{2}} today. Reason given by the courier: {{3}}. Please choose what you would like us to do.` |
| Footer | `No reply means the courier will try again` |
| Buttons | Quick reply · "Deliver again" · Quick reply · "Change address" · Quick reply · "Cancel order" |

Samples: `{{1}}` Anjali · `{{2}}` SJ10484 · `{{3}}` Customer not available

**Hindi (`hi`) body:** `नमस्ते {{1}}, कूरियर आज आपका Shiva Jewel ऑर्डर {{2}} डिलीवर नहीं कर सका। कूरियर द्वारा बताया गया कारण: {{3}}। कृपया बताएँ कि हम आगे क्या करें।`
Hindi buttons: "फिर से डिलीवर करें" · "पता बदलें" · "ऑर्डर कैंसल करें"

**Note:** "Change address" makes the store reply with a secure link to update the address (a reply inside the 24-hour customer-service window, which needs no template). **Confirm with operations** whether "No reply means the courier will try again" matches Shiprocket's default NDR behaviour. If it doesn't, change the footer.

---

## 9 · `sj_order_cancelled` (UTILITY)

| Field | Value |
|---|---|
| Body | `Hi {{1}}, your Shiva Jewel order {{2}} has been cancelled. Reason: {{3}}. {{4}}` |
| Footer | `Shiva Jewel` |
| Button | URL · "Order details" · `https://{DOMAIN}/o/{{1}}` |

Samples: `{{1}}` Rahul · `{{2}}` SJ10483 · `{{3}}` Cancelled at your request · `{{4}}` Your refund of ₹1,849 will reach your original payment method within 5 to 7 working days.

**Note:** Meta doesn't allow a body to **end** with a variable. If this is rejected, end the body with fixed text, for example `… {{4}} Thank you.` Variable `{{4}}` is the refund sentence for prepaid orders, or "No payment was taken." for COD.

---

## 10 · `sj_refund_processed` (UTILITY)

| Field | Value |
|---|---|
| Body | `Hi {{1}}, a refund of ₹{{2}} for your Shiva Jewel order {{3}} has been processed to your {{4}}. Reference: {{5}}. It may take a few working days to appear in your account.` |
| Footer | `Shiva Jewel` |
| Button | URL · "Order details" · `https://{DOMAIN}/o/{{1}}` |

Samples: `{{1}}` Priya · `{{2}}` 2,449 · `{{3}}` SJ10482 · `{{4}}` original payment method · `{{5}}` rfnd_N4Gx2Lk9

---

## 11 · `sj_return_request_received` (UTILITY)

| Field | Value |
|---|---|
| Body | `Hi {{1}}, we have received your return request {{2}} for order {{3}}. Our team will review it within 24 hours and update you here.` |
| Footer | `Shiva Jewel` |
| Button | URL · "Return status" · `https://{DOMAIN}/r/{{1}}` |

Samples: `{{1}}` Anjali · `{{2}}` RT2051 · `{{3}}` SJ10484

## 12 · `sj_return_approved` (UTILITY)

| Field | Value |
|---|---|
| Body | `Hi {{1}}, your return request {{2}} for order {{3}} has been approved. The courier will pick up the item on {{4}}. Please pack it with the numbered Shiva Jewel tag attached.` |
| Footer | `Shiva Jewel` |
| Button | URL · "Return status" · `https://{DOMAIN}/r/{{1}}` |

Samples: `{{1}}` Anjali · `{{2}}` RT2051 · `{{3}}` SJ10484 · `{{4}}` Fri, 26 Dec

## 13 · `sj_return_result` (UTILITY)

Used for "rejected", "received" and "quality check passed/failed". The store fills in the status and the next-step sentence.

| Field | Value |
|---|---|
| Body | `Hi {{1}}, update on your return request {{2}} for order {{3}}: {{4}}. Next step: {{5}}. You can see the details using the button below.` |
| Footer | `Shiva Jewel` |
| Button | URL · "Return status" · `https://{DOMAIN}/r/{{1}}` |

Samples: `{{1}}` Anjali · `{{2}}` RT2051 · `{{3}}` SJ10484 · `{{4}}` Quality check passed · `{{5}}` Your store credit of ₹1,200 has been added to your account

---

## 14 · `sj_abandoned_cart` (MARKETING, Phase 2)

Sent only to customers who **opted in** to WhatsApp marketing, at most twice (1 hour and 24 hours), and stopped at once on purchase or opt-out (Flow F).

| Field | Value |
|---|---|
| Header (image) | Product photo (sample image required at submission) |
| Body | `Hi {{1}}, you left {{2}} in your Shiva Jewel cart. Your cart is saved. Tap below to view it whenever you are ready.` |
| Footer | `Reply STOP to stop these messages` |
| Button | URL · "View cart" · `https://{DOMAIN}/c/{{1}}` |

Samples: `{{1}}` Priya · `{{2}}` the Rajwadi Rani Haar Set

**Note:** no fake urgency (PRD §16). Don't write "only 1 left" or "hurry" unless it's true from real stock, and leave it out entirely in this template. Meta also offers its own "Stop promotions" button option on marketing templates. Prefer that to the footer text if it's available.

## 15 · `sj_review_request` (MARKETING, Phase 2)

Treated as marketing to be safe. It asks for engagement, and RV-03 may add a reward.

| Field | Value |
|---|---|
| Body | `Hi {{1}}, we hope you are enjoying your {{2}}. Would you share a quick review? It helps other customers choose. {{3}}` |
| Footer | `Reply STOP to stop these messages` |
| Button | URL · "Write a review" · `https://{DOMAIN}/review/{{1}}` |

Samples: `{{1}}` Priya · `{{2}}` Rajwadi Rani Haar Set · `{{3}}` Add a photo and get a ₹50 coupon for your next order.

**Note:** `{{3}}` must be the same for every rating (RV-03: reward whatever the rating). Never offer a reward only for good reviews.

## 16 · `sj_back_in_stock` (MARKETING, Phase 2)

| Field | Value |
|---|---|
| Header (image) | Product photo |
| Body | `Hi {{1}}, {{2}} is back in stock at Shiva Jewel, as you asked us to tell you. Tap below to see it.` |
| Footer | `Reply STOP to stop these messages` |
| Button | URL · "View product" · `https://{DOMAIN}/p/{{1}}` |

Samples: `{{1}}` Rahul · `{{2}}` the Micro-polish Bangle Set (size 2.6)

## 17 · `sj_account_deleted` (UTILITY)

Sent after "Delete my account and data" (AC-05, added in Task 4.5). No variables, no buttons.

| Field | Value |
|---|---|
| Body | `Your Shiva Jewel account and your personal data are deleted, as you asked. If you bought something from us, we keep the invoice for as long as tax law requires, and use it for nothing else. If an order placed without logging in, with your contact details, is still on its way, its delivery address is deleted after it has arrived.` |
| Footer | `Shiva Jewel, Najafgarh, New Delhi` |

## 18 · `sj_account_not_deleted` (UTILITY)

Sent when an order came in after the customer asked for the deletion (rare).

| Field | Value |
|---|---|
| Body | `We could not delete your Shiva Jewel account, because an order is still open: {{1}}. We need your name and address until it is delivered, returned or cancelled. Nothing was deleted. After that, please log in and ask for the deletion again.` |
| Footer | `Shiva Jewel, Najafgarh, New Delhi` |

Sample: `{{1}}` 10482

---

## 19 · `sj_contact_changed` (UTILITY)

Sent to the earlier email or number when a customer adds or changes how they log in.

| Field | Value |
|---|---|
| Body | `The {{1}} for logging in to your Shiva Jewel account was added or changed just now. All other devices were logged out. If this was you, you don't need to do anything. If not, please contact us right away.` |
| Footer | `Shiva Jewel, Najafgarh, New Delhi` |

Sample: `{{1}}` mobile number

---

## 20 · `sj_payment_returned` (UTILITY)

Sent when money goes back without an order: paid twice, or too late for a piece that is sold (Task 6.6; T30, T32), for a coupon that is used up (ADR 0033), or after the order had closed.

| Field | Value |
|---|---|
| Header (text) | `We are sending your money back` |
| Body | `Hi {{1}}, {{2}} You don't need to do anything. It usually takes 5 to 7 working days until the money is in your account. {{3}}` |

Samples: `{{1}}` Anjali · `{{2}}` we received ₹1,299 from you a second time for the same order. We are sending this second payment back in full. Your order isn't affected. · `{{3}}` We are sorry for the trouble.

A text that is mostly variables may be refused. Then split it in two templates, "paid twice" and "too late", in Task 10.1. The apology coupon in `{{3}}` may make Meta call it Marketing: leave it out of
the WhatsApp message then, the email has it.

---

## What Meta usually rejects, and how we avoid it

| Reason for rejection | How these drafts avoid it |
|---|---|
| A variable at the **very start or very end** of the body | Every body starts with "Hi" and ends with fixed text (see the note on template 9) |
| Two variables side by side, or too many variables for the amount of text | Variables are separated by words; long free-text variables are avoided |
| Missing or unrealistic **sample values** | Realistic samples given for every variable |
| **Promotional** wording in a utility template ("offer", "discount", "shop now", "sale") | Utility templates mention only the order; offers live only in marketing templates |
| Wrong **category** (e.g. a cart reminder submitted as utility) | Cart, review and back-in-stock reminders are marketing |
| **URL shorteners** or URLs on another domain than your business | Buttons use your own domain only |
| Asking for **sensitive data** (card numbers, full bank details, OTPs from the customer, ID documents) in the chat | We never ask for these on WhatsApp; COD refund details go through a secure web form |
| Content that **threatens** or pressures | Neutral wording; no fake deadlines |
| Bad formatting: emojis in authentication templates, too many line breaks, spelling errors | Plain text; proof-read before submitting |
| **Duplicate** of an existing template with a different name | One template per purpose |
| Language mismatch (text not in the declared language) | English under `en`, Devanagari under `hi`; Hinglish only as a separate template, if at all |

## After approval

1. Copy each approved **template name and language code** into the store's notification config (Phase 10, Task 10.1).
2. Keep this file as the master copy. Change a template here first, then resubmit in WhatsApp Manager.
3. Meta may pause a template that gets poor feedback (blocks, reports). The store's message log shows failures, and the owner gets an alert (Phase 10).
