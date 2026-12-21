# Policy page drafts: notes for the lawyer and the owner

**Status:** DRAFT v0.1 · 21 Dec 2026 · for the lawyer's review, not final legal text.
**Based on:** PRD v2.1 sections 11, 19, 20 and 21, and `docs/decisions.md`.

## How to read these drafts

| Mark | Meaning |
|---|---|
| `[₹999]`, `[7 days]` | A number that comes from a store setting the owner can change in admin. The default agreed in `docs/decisions.md` is shown. When the site is built, these are filled in automatically from the settings, so the page and the checkout always agree. |
| `{LEGAL_NAME}` | Information the owner must supply (legal name, GSTIN, officer details, and so on). |
| **LAWYER:** | A point the lawyer must confirm or rewrite. |

## Files

| File | Page on the site |
|---|---|
| `shipping.md` | /policies/shipping |
| `cod.md` | /policies/cod |
| `returns.md` | /policies/returns |
| `cancellation.md` | /policies/cancellation |
| `privacy.md` | /policies/privacy |
| `terms.md` | /policies/terms |
| `grievance.md` | /grievance |
| `contact.md` | /contact |

## Owner placeholders to fill (once, used in every file)

| Placeholder | Example / note |
|---|---|
| `{LEGAL_NAME}` | The registered business name (as on the GST certificate) |
| `{ENTITY_TYPE}` | Proprietorship / partnership firm |
| `{GSTIN}` | 15-character GSTIN |
| `{ADDRESS}` | 324 Nawada Bazar, Najafgarh, New Delhi 110043 (must match GST and shop registration) |
| `{PHONE}` / `{WHATSAPP}` | Customer care number(s) |
| `{EMAIL_SUPPORT}` | e.g. support@{DOMAIN} |
| `{DOMAIN}` | The website domain |
| `{HOURS}` | Support hours, e.g. Mon–Sat, 10:00 am – 7:00 pm |
| `{GRIEVANCE_OFFICER_NAME}`, `{GRIEVANCE_OFFICER_DESIGNATION}`, `{GRIEVANCE_EMAIL}`, `{GRIEVANCE_PHONE}` | The named grievance officer (Q7 in decisions.md) |
| `{STORE_HOURS}`, `{MAP_LINK}` | Shop opening hours; Google Maps link to the store |
| `{CONSUMER_CARE_NAME}` | Name of the consumer-care office or person (Legal Metrology) |
| `{LAST_UPDATED}` | Date each page is published |

## Points for the lawyer across all pages

1. **LAWYER:** Check every page against the Consumer Protection (E-Commerce) Rules 2020, the E-Commerce Amendment Rules 2026 (prior-price display from 1 Jan 2027, National Consumer Helpline tie-up, annual dark-pattern self-audit), the Guidelines for Prevention and Regulation of Dark Patterns 2023, the Legal Metrology (Packaged Commodities) Rules, the DPDP Act 2023 and DPDP Rules 2025, and the Information Technology Act 2000 and its rules.
2. **LAWYER:** Hygiene exclusion for earrings. We exclude earrings from change-of-mind returns only. Damaged, defective or wrong earrings are still replaced or refunded. Please confirm the wording.
3. **LAWYER:** Whether shipping charges may be kept when a prepaid order is refused at the door (RTO). The PRD doesn't decide this, and the drafts promise a full refund until you advise otherwise.
4. **LAWYER:** Cross-border processing. Some service providers (Cloudflare, Meta, Google, Resend, Sentry) may process data outside India. Please confirm the notice wording under the DPDP Rules.
