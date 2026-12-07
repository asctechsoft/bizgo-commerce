# DP-002 Review — Storefront catalogue cards with sale price and discount from back-office data

Stage 5 · Review, then stage 6 · human decision.

## AI review summary

Reviewed: working tree (uncommitted), 2026-12-07; self-review by the AI author, not independent

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | medium | `dev:fixtures` re-synced demo prices on every start and would have overwritten prices staff set in the back-office | fixed: no reprice unless `FIXTURES_REPRICE=1` |
| 2 | medium | `POST /admin/prices` could never change a price in force (overlap error) | fixed: replaces the rule in force, history kept; test updated for bounded windows |
| 3 | low | "Từ" label shown when several packs share one price | fixed + test |
| 4 | info | Storefront serves stale-while-revalidate (30 s) data right after an API restart | accepted, existing behaviour |
| 5 | info | Back-office SKU price form not seen signed in | open: needs the owner's TOTP session |

## Checklist (tick only what was actually verified)

- [x] Every new/changed endpoint declares realm, permission and (if sensitive) fresh-MFA
- [x] No role sees data it should not (factory DTOs have no money/PII; own/assigned scoping server-side)
- [x] Money, stock, order/payment state decided by the backend only; idempotent where retried
- [x] Sensitive writes audited without secrets in the audit row
- [x] Input validated server-side; client checks are only a convenience
- [x] Migration is additive or has a rollback note; applied migrations untouched
- [x] OpenAPI snapshot, contracts client and generated docs regenerated
- [x] All user-visible text is Vietnamese and lives in messages/*.json
- [ ] Layout checked at 320, 768, 1440 px and keyboard/focus order — catalogue page checked at 320/768/1440 with no horizontal overflow; back-office form and keyboard/focus order NOT checked
- [ ] Nothing presented as working that is mocked or a placeholder
- [x] ADR / DECISION_LOG updated for any architectural change

## Human decision

Decision: PENDING  By:  Date:

Notes:
