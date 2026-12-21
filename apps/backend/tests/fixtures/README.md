# Recorded webhook and API fixtures

Real-shaped messages from outside services, replayed in tests with msw (`tests/helpers/msw.ts`).

Rules (CLAUDE.md rules 11 and 14):
- **Only record from test/sandbox accounts**, never live ones. The repo is public.
- **Never invent a payload.** Each file comes from the provider's official docs (link it) or from a real
  test-mode event. Record the API version and date in the file name or a sibling note.
- Replace anything personal with fake values (names, phones, emails, addresses) before committing.
- Keep the exact field names and types the provider sends; tests depend on them.

Folders: `razorpay/` (Phase 2A payments and refunds), `shiprocket/` (Phase 6 shipping).
