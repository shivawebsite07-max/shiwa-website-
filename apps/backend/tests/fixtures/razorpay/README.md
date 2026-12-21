# Razorpay fixtures (added in Phase 2A)

Empty on purpose: no payload is written from memory (CLAUDE.md rule 14).
When the Razorpay payment provider is built, add test-mode webhook bodies here, for example
`payment.captured`, `payment.failed`, `refund.processed`, each with its signature header recorded in the test,
taken from Razorpay's docs for the API version we use or from a real test-mode event.
