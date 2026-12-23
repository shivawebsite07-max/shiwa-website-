# ADR 0013: Messages to customers

Date: 22 Dec 2026 · Status: accepted · Task 4.1
PRD: §7, §9, §12, §14.14, §18 (message log); AC-01, CO-02

## Context
Login codes are the first messages the shop sends; order messages follow in Phase 10. The owner chose email codes first
and WhatsApp later (`docs/decisions.md` Part 0, item 8).

## Decision
1. **One way in:** `queueMessage()` checks the message, notes it in `message_log` and puts it into Medusa's Redis queue
   (3 tries, growing delays). The subscriber `message-send` sends it. Texts are in `src/messaging/templates.ts`.
2. **Two channels.** Email uses the SMTP settings. WhatsApp sits behind `WhatsAppSender`; until Phase 10 the only one is
   `ConsoleSender`, which writes to the test inbox (Mailpit) and nowhere else, even when email goes through Gmail.
3. **Never twice.** A key per message is unique in the database, and one SQL statement lets only one worker take a
   message. If the connection breaks after the text may have left, the message becomes `unknown` and is **not** tried
   again. A customer can ask for a new code; a double message can't be taken back.
4. **Nothing private is kept.** The log holds a masked receiver (`98******10`, `pr***@example.com`; a database rule),
   never the text or code. What waits in Redis is encrypted (AES-256-GCM, key derived from `COOKIE_SECRET`).
5. **Failed messages** are the log rows `failed` and `unknown`. The owner gets a Telegram alert, except for a mistyped
   address. A check every 10 minutes closes messages that a crash left behind.
6. **The live shop doesn't start** while email or WhatsApp points at the test inbox.

## Alternatives
- Medusa's Notification Module: it stores the receiver and the content (with the code) in its own table. Phase 10 decides
  whether order messages use it.
- Trying again after an unclear break: fewer lost messages, but some arrive twice.

## Consequences
- **Not built, on purpose:** the real WhatsApp sender, its error names and `POST /hooks/whatsapp` with Meta's signature
  check. Meta's documentation could not be opened from the build machine, so nothing was written from memory (rule 14).
  All of it is due in Phase 10 and must work before the launch gate.
- Changing `COOKIE_SECRET` makes messages waiting at that moment unreadable (they are listed as failed).
- Proof: `integration-tests/http/messages.spec.ts` (real queue, database and inbox) and the unit tests beside the code.
