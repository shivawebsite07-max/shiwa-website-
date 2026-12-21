# Requirement trace

One row per PRD requirement ID once work on it starts. Status values:
`not started` · `content ready` (text/data exists, no code yet) · `in progress` · `done + tested` · `deferred` (with reason).
A requirement is only `done + tested` when the code is merged **and** a named test proves it.

Last updated: 21 Dec 2026 (end of Phase 0).

## Phase 0 · Groundwork (PRD milestone M1)

Phase 0 builds no store code. It produces the decisions, rules, text and data that later phases turn into code.

| ID / section | What | Files | Tests | Status |
|---|---|---|---|---|
| §28 decisions 1–24 | Business decisions and setting defaults | `docs/decisions.md`, `docs/Shiva-Jewel-Decisions.pdf` | n/a (document) | content ready: agreed 21 Dec 2026; partner signature pending |
| §2 "What we still need" | Owner inputs | `docs/decisions.md` Part 4 | n/a | **partial**: Q6, Q7, Q9, Q10 blank |
| CP-04 | Policy pages from §21 + grievance officer | `content/policies/*.md` | n/a (legal text; lawyer review) | content ready (DRAFT). Pages are built in Phase 13 |
| CP-02 | Contact page text (Legal Metrology consumer care) | `content/policies/contact.md` | n/a | content ready (DRAFT, placeholders) |
| §20 / §21 | Legal + store policies (DPDP notice, E-Commerce Rules, returns, COD) | `content/policies/*.md` | n/a | content ready; LAWYER: points open |
| §14.14 | WhatsApp templates (OTP + utility + P2 marketing) | `docs/whatsapp-templates.md` | n/a | content ready; submit to Meta when the WhatsApp account is verified (Phase 10 sends them) |
| Appendix D | Product data sheet columns and rules | `catalogue/README.md`, `catalogue/product-template.csv` | `catalogue/tools/test_validate_catalogue.py` | content ready; server import = AD-01 in Phase 3 |
| PD-01 | 5–8 photos per product (data rule) | `catalogue/README.md` §5, checker | `test_image_names_must_follow_code`, `test_image_file_must_exist` | content ready (warns under 5 photos); gallery UI in Phase 13 |
| PD-02 | Product video (data rule) | checker | `test_video_must_be_youtube` | content ready; player in Phase 13 |
| PD-06 | Specification fields (finish, base metal, stones, weight, dimensions, closure) | template columns, checker | `test_weight_not_finite`, `test_unknown_filter_value`, `test_valid_rows_pass` | content ready; spec table in Phase 13 |
| PD-07 | Honest disclosure, no real-metal claims | `catalogue/README.md` §4, checker, `CLAUDE.md` rule 19 | `test_banned_real_metal_words`, `test_bare_gold_is_a_warning`, `test_gold_plated_is_fine`, `test_real_metal_blocked` | content ready; the server-side check and the disclosure line on the page come in Phases 3 and 13 |
| CP-06 | Size guide data (bangle sizes) | `size_options` rules | `test_stock_must_cover_every_size`, `test_stock_duplicate_size` | partial: size list only; size-guide page in Phase 13 |
| §21 returns (earrings, made-to-order) | Non-returnable flags | checker | `test_earrings_never_returnable`, `test_made_to_order_never_returnable` | content ready; enforced in returns logic, Phase 7 |

### Outside-the-code items for M1 (owner)
| Item | Status (owner-reported unless noted) |
|---|---|
| Accounts in business name, Bitwarden, 2FA | Owner says done; not verifiable by Claude |
| Razorpay / Shiprocket / Meta applications | Owner says submitted; Razorpay may wait for the Phase 2A site |
| Lawyer booked | Done (owner) |
| Reviewer shortlisted | Done (owner) |
| CA confirmation (GSTIN, HSN 7117, 3%) | **Deferred** by owner; needed before Phase 8 |
| Domain on Cloudflare | **Deferred** by owner (decision 4); only a nameserver change |
| First 20 real products | **Replaced by 20 dummy products** (codes 9001–9020) by owner choice |

## Tests T01–T42
None apply to Phase 0. The first ones arrive in Phase 1 (CI) and Phase 3.
