# ADR 0014: Login with a code, sessions and shop settings

Date: 22 Dec 2026 · Status: accepted · Task 4.2
PRD: §12 (OTP row), AC-01, CO-02, T21, T37; owner's choices in `docs/decisions.md` Part 0, item 8

## Context
Customers log in with a 6-digit code by email, later also on WhatsApp. Medusa 2.25.1 has no login with a code. Its
login tokens can't be taken back: Medusa never asks whether a customer logged out.

## Decision
1. **Codes** live in our table `login_code`: random (Node's crypto), 5 minutes, 5 tries, one use. Only keyed hashes are
   saved (HMAC-SHA256, key derived from `COOKIE_SECRET`), also of the phone, email and internet address; a database rule
   refuses anything else. A code belongs to one request (`request_id`), one receiver and one purpose, so strangers can't
   use up a customer's tries.
2. **Limits in PostgreSQL, not Redis.** The task text named Redis. A direct Redis client would be a new dependency, and
   the plan promised none. One transaction with a lock counts and saves, which is just as exact, survives a restart and
   gives the owner's counter for free. Windows slide; the shop-wide limit runs from midnight to midnight in India.
3. **Turnstile first**, checked on the server. If Cloudflare can't be reached, nobody gets a code and the owner is told.
4. **No answer tells whether an account exists:** asking for a code never looks up a customer.
5. **Medusa's auth module** keeps which email or phone belongs to which account (providers `email-code` and
   `phone-code`, `src/modules/code-login`). They only accept a value set by our own server code. Medusa's `/auth` routes
   are closed for customers, twice: `authMethodsPerActor` and `staffLoginOnly`.
6. **Sessions:** the token is Medusa's kind plus the id of a row in `customer_session`. `guardCustomerSession` runs on
   every `/store` route and treats a token without an open row as not logged in. So logging out, on one device or on all,
   works at once. 30 days. The storefront keeps the token in an HttpOnly, Secure (live), SameSite=Lax cookie.
7. **A second way in** (`/store/customers/me/contacts`) is added only after a code. If it belongs to another account, it
   is refused; two accounts are never joined.
8. **Cart:** the visitor's cart goes to the customer, plus the pieces of their earlier cart. For the same piece the
   higher number counts. A cart of another account, or one that is being paid for, is left alone.
9. **Shop settings** (rule 13): `src/settings` defines them, `shop_setting_change` keeps every change with who made it.

## Consequences
- One small database lookup for each request of a logged-in customer.
- The live shop needs `TRUSTED_IP_HEADER` with the visitor's address, set by our own proxy for the backend **and** the
  storefront (Phase 2B). It refuses to start without it, or with Cloudflare's test key.
- Changing `COOKIE_SECRET` makes codes sent in the last 5 minutes useless. Changing `JWT_SECRET` logs everybody out.
- A customer whose email was changed by staff in admin still logs in with the old one. Customers change it themselves.
- Turnstile was checked on 22 Dec 2026 against Cloudflare's documentation and the real service (test keys).
