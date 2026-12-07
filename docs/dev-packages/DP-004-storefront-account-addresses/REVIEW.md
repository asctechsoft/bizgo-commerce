# DP-004 Review — Storefront account overview and address book

Stage 5 · Review, then stage 6 · human decision.

## AI review summary

Reviewed: working tree (uncommitted, with DP-002/DP-003). Full gate PASS (343 tests) after the map was switched from Google to Goong.

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | medium | Goong provider never run against a live key; API shapes taken from vendor docs (the OpenStreetMap path was run in the browser: map, search, pin, form fill) | deferred: owner supplies the two Goong keys; without them the map is hidden and the selector form works (verified in browser) |
| 2 | medium | Divisions dataset is the pre-2025 3-level structure | accepted for now, documented in ADR-0023; owner decision needed |
| 3 | low | Pin is user-supplied; not used for delivery/price | by design (ADR-0023); bounds enforced in DB + API |
| 4 | low | Province strings must equal `delivery.allowed_provinces` | dataset stores names without Thành phố/Tỉnh; unit-tested |
| 5 | low | `@types/google.maps` added as a devDependency only | accepted |

## Checklist (tick only what was actually verified)

- [x] Every new/changed endpoint declares realm, permission and (if sensitive) fresh-MFA (customer realm, own data; no MFA needed)
- [x] No role sees data it should not (addresses scoped by user id; test: foreign address → NOT_FOUND)
- [x] Money, stock, order/payment state decided by the backend only; idempotent where retried (no money paths touched)
- [ ] Sensitive writes audited without secrets in the audit row (address writes were not audited before; unchanged)
- [x] Input validated server-side; client checks are only a convenience
- [x] Migration is additive or has a rollback note; applied migrations untouched
- [x] OpenAPI snapshot, contracts client and generated docs regenerated
- [x] All user-visible text is Vietnamese and lives in messages/*.json
- [x] Layout checked at 320, 768, 1440 px (no horizontal overflow); keyboard/focus order not checked
- [ ] Nothing presented as working that is mocked or a placeholder (map untested without a key)
- [x] ADR / DECISION_LOG updated for any architectural change

## Human decision

Decision: <!-- APPROVED / CHANGES REQUESTED -->  By: <!-- name --> Date: <!-- date -->

Notes:
