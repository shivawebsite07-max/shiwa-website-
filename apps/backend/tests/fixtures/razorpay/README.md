# Razorpay fixtures (Tasks 6.2 and 6.3)

- `*.recorded.json`: answers of the shop's own **test** account, API v1, 24 Dec 2026, unchanged. No customer data was sent.
- `*.docs.json`: copied from Razorpay's Indian documentation on 24 Dec 2026: [payments of an order](https://razorpay.com/docs/api/orders/fetch-payments.md)
  [payment](https://razorpay.com/docs/webhooks/payments.md), [order](https://razorpay.com/docs/webhooks/orders.md), [refund](https://razorpay.com/docs/webhooks/refunds.md)
  and [dispute](https://razorpay.com/docs/webhooks/disputes.md) events. The people in them are Razorpay's examples.
- `payments-list.recorded.json`, `refunds-list.recorded.json`: the owner's own test payments of 24 Dec 2026 (one captured, one refunded in full) as the API gives them.
  Email, phone, description and the card's last digits are replaced by Razorpay's own example values.
- `disputes-list.docs.json` and `settlement-recon.docs.json`: copied on 27 Dec 2026 from [all disputes](https://razorpay.com/docs/api/disputes/fetch-all.md) and
  [what was paid out](https://razorpay.com/docs/api/settlements/fetch-recon.md). The test account has neither, so real ones aren't recorded yet.
- TODO(Task 2B.2): also record a failed and an authorized payment and one by UPI, after somebody has gone through docs/payment-test-script.md, and real webhooks.
