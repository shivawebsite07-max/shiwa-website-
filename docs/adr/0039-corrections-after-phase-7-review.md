# ADR 0039: Corrections after the review of Phase 7

Date: 27 Dec 2026 · Status: accepted · review of Tasks 7.1 to 7.5 (Prompt Book C.5)
PRD: §11, AD-06, AD-16, AD-20, RX-03, RX-05, RX-06, T18, T19, T20, T36, rules 4 to 8. Changes ADR 0035, 0036, 0037 and 0038 where they differ.

## Context

The review found 22 faults (`docs/reviews/phase-7-review.md`). Most have the same root: refunds, returns, store credit, cancelling and disputes were each right alone, but not when two of them met in one order.

## Decision

1. **Only people work in the admin.** A request with a secret API key gets 403 on every `/admin` address (`src/api/_guards/people-only.ts`). Who asks and who approves must be two people, and a key isn't one.
2. **What is left is worked out in one place:** `leftToRefund()` for a payment, `leftOfOrder()` for an order: paid, minus what the bank took, minus everything that was asked for and not refused, minus what went back without a request of ours. Nothing is counted twice.
3. **A return never asks for more than is left.** Did goodwill go back before, the pieces share the rest. Is less left than the pieces are worth, while another refund isn't decided yet or a bank has the money, the return waits for that. Is nothing left, it ends, and the customer hears why.
   So goodwill that was given earlier makes a later refund of the same order smaller: together never more than was paid.
4. **Each part of a return is decided by itself.** A return can have two parts, money and store credit (which also pays the replacement). Was only one refused, only its pieces get another round. For that each piece keeps `round` and `paid_paise` (what of it has gone back in an earlier round).
   A piece that was paid back in part can't be exchanged any more, or the customer would get it and the money.
5. **A piece brings what the customer was told,** to the paisa: `return_piece.value_paise`, fixed when the return is asked for. The replacement of a damaged piece costs exactly that, so it is always free. When less is left (3), it costs less too.
6. **Order of the locks, everywhere:** the order (`order_ops`), then its payments (`payment_balance`), then the refund, return or dispute.
7. **The bank comes first.** Does a refund fail while a bank takes the money, the money is held for the bank before the refund could be tried again. Has Razorpay sent a refund all the same, the dispute lets go of as much as that needs: what has happened at Razorpay is a fact.
8. **A cancelled order gives everything back.** What still waits for an approval is refused with "the order was cancelled" and is part of the cancellation. What couldn't go back at that moment is asked for again every hour, and stands in the owner's daily list until it has gone.
   What a person has refused is not asked for again.
9. **An account counts as checked only by the person who has opened it.**
10. **Everything that a return still needs is looked at every minute:** its credit, its replacement (also while the checkout is closed), its way back into the stock.
11. **Production needs `FILE_STORAGE=s3`,** or it doesn't start. Photos of parcels must not lie in a folder of the server that no backup knows.

## Alternatives

- Closing only Medusa's page for API keys: a key made before, or in another way, would still count.
- Refusing the whole return when one part is refused: the customer would lose the replacement or credit that was right.
- Taking goodwill out of the sum, so that a return pays its full worth on top: more than the customer has paid would go back, and Razorpay refuses that anyway.

## Consequences

- A program that needs the admin one day (a report, a data tool) needs a decision of its own.
- The database changes: `Migration20261227230000`. Tried on a copy of the owner's local database.
- Two questions for the owner came up; they wait in `docs/later.md` part 2: a replacement that is damaged itself, and a check that was entered by mistake.

## Proof

`review-phase7.spec.ts` (29 tests), `src/returns/__tests__/rules.test.ts`, `src/lib/__tests__/live-key-guard.test.ts`.
