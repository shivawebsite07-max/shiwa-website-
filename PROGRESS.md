# Progress log

## Phase 0 · Groundwork (PRD milestone M1): complete, 21 Dec 2026

### Milestone checklist (from the Prompt Book)
- [x] Decisions 1–24 recorded in `docs/decisions.md` (Task 0.1). Partner signature still pending.
- [x] All accounts exist in the business's name; credentials in Bitwarden; 2FA on every account. *(Owner-reported; Claude can't verify. The GitHub repo is under a personal account, not an organisation; see open items.)*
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

### Open questions for the owner
1. **The GitHub repo is PUBLIC.** The PRD, decisions and business plan are visible to anyone. Make it private (GitHub → Settings → General → Danger Zone → Change visibility), or confirm that public is intended.
2. Q6 GSTIN / legal name · Q7 grievance officer · Q9 925 silver · Q10 backup person.
3. C2: date for the independent security test.
4. Support hours (needed in policies and templates).
5. Partner signature on `docs/decisions.md`.

### Owner to-do outside the code
- Send `content/policies/` to the lawyer, if not already done.
- Ask the CA to confirm GSTIN, HSN 7117 at 3%, and the GST treatment of shipping, COD fee and gift wrap. Needed before Phase 8.
- Optional: move the repo into a GitHub organisation in the business's name (step 0-c asked for one).
- Submit the WhatsApp templates once the Meta business account is verified.
- Replace the dummy products with the real first 20 (photos + sheet) before Phase 13.

## Next: Phase 1 · Repository and local foundation (Task 1.1)
