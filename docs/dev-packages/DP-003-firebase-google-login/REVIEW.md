# DP-003 Review — Google login/registration via Firebase

Stage 5 · Review, then stage 6 · human decision.

## AI review summary

Reviewed: working tree (uncommitted), 2026-12-07; self-review by the AI author, not independent

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | high (design) | A Google account with the same e-mail as a staff account could otherwise reach the back-office | fixed: any non-customer role → 403, tested |
| 2 | high (design) | Abandoned/squatted sign-up for someone's e-mail would block or hijack the real owner | fixed: takeover deletes the squatter password, requires consent, tested |
| 3 | medium | Unknown `kid` could make the API hammer Google | fixed: refetch at most once a minute |
| 4 | medium | Token or reason leaking to client/logs | reason logged only, token never; client gets one generic code |
| 5 | info | Live JWKS fetch from Google not covered by tests | open: needs a real sign-in from the owner |
| 6 | info | Google users have no password | accepted; password reset works once D15 delivers messages |

## Checklist (tick only what was actually verified)

- [x] Every new/changed endpoint declares realm, permission and (if sensitive) fresh-MFA — public, customer realm only, rate limited
- [x] No role sees data it should not (factory DTOs have no money/PII; own/assigned scoping server-side)
- [x] Money, stock, order/payment state decided by the backend only; idempotent where retried
- [x] Sensitive writes audited without secrets in the audit row
- [x] Input validated server-side; client checks are only a convenience
- [x] Migration is additive or has a rollback note; applied migrations untouched
- [x] OpenAPI snapshot, contracts client and generated docs regenerated
- [x] All user-visible text is Vietnamese and lives in messages/*.json
- [x] Layout checked at 320, 768, 1440 px (login + register: Google button present, no horizontal overflow); keyboard/focus order NOT checked
- [ ] Nothing presented as working that is mocked or a placeholder — real Google popup login NOT verified by the AI
- [x] ADR / DECISION_LOG updated for any architectural change

## Human decision

Decision: PENDING  By:  Date:

Notes:
