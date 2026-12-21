# Progress log

## Phase 0 · Groundwork (PRD milestone M1): complete, 21 Dec 2026

### Milestone checklist (from the Prompt Book)
- [x] Decisions 1–24 recorded in `docs/decisions.md` (Task 0.1). Partner signature still pending.
- [x] All accounts exist in the business's name; credentials in Bitwarden; 2FA on every account. *(Owner-reported. GitHub stays on the personal account by owner choice.)*
- [x] Razorpay, Shiprocket and Meta/WhatsApp applications submitted. *(Owner-reported. Razorpay may wait for the Phase 2A coming-soon site.)*
- [~] Policy drafts sent to the lawyer; ~12 WhatsApp templates plus the OTP template ready to submit. *(Drafts and 16 templates are ready. The lawyer is booked; the owner should confirm the drafts were sent.)*
- [x] Appendix D sheet filled for the first 20 products, with photos named by code. *(**Dummy** products 9001–9020 by owner choice; real products come later.)*

### Done
- `docs/decisions.md` (+PDF): all 24 decisions agreed. 3: owner builds; 4: local-first until Phase 2B; 19: owner runs operations.
- `CLAUDE.md`: project rules for Claude.
- `content/policies/`: 8 policy drafts (DRAFT, with LAWYER: notes) and a placeholder list.
- `docs/whatsapp-templates.md`: 16 Meta templates (13 auth/utility for launch, 3 marketing for P2).
- `catalogue/`: CSV template, instructions, "ready" checklist, 20 dummy products with placeholder photos.
- `catalogue/tools/validate_catalogue.py`: sheet checker, with 29 tests (stdlib `unittest`). Review fixes on 21 Dec: no crash on a short row or a missing `--images` value; rejects a weight of `inf`/`nan` and a size listed twice in `stock_qty`.
- `docs/requirements-trace.md` and `docs/adr/0001` started.

### Owner choices (21 Dec 2026, after the gate)
- The repo stays **public**, so nothing private is ever committed (CLAUDE.md rule 11).
- GitHub stays on the owner's **personal account**. There is no organisation.
- Open questions are asked **only when the phase that needs them starts**.

### Open questions: ask only when needed (full list in docs/decisions.md Part 4)
| Ask at | Question |
|---|---|
| Start of Phase 2A | Q6 GSTIN / legal name / entity type · Q7 grievance officer · Q11 support hours. Also confirm the policy drafts reached the lawyer |
| Start of Phase 3 | Q9 any real 925 silver pieces? |
| Start of Phase 5 | Q13 CA confirmation of GST (final before Phase 8) |
| When Meta verifies the business (by Phase 10) | Submit the WhatsApp templates in `docs/whatsapp-templates.md` |
| Start of Phase 11 | Q10 backup person and role |
| Phase 12 | Q12 book the independent security review date |
| Before Phase 13 | Real first 20 products replace the dummy ones |
| Before Phase 15 | Q14 partner signature on decisions |

## Next: Phase 1 · Repository and local foundation (Task 1.1)
