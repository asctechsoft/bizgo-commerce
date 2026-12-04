# DP-001 Review — Staff accounts, forced password change, forgot/reset password

Stage 5 · Review, then stage 6 · human decision.

## AI review summary

Reviewed: working tree (uncommitted), 2026-12-04; self-review by the AI author — not independent

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | low | `scripts/gate.mjs` used `toFixed` (blocked by project lint rule) and its test summary regex missed vitest ANSI output (reported "0 tests") | fixed; gate now reports 287 tests / 29 files |
| 2 | info | Forgot-password cannot deliver in production (D15); UI shows the 503 message | accepted, blocked decision |
| 3 | info | Accounts page, forced-password screen and dialogs not seen signed in | open — needs a human run with an OWNER login |

## Checklist (tick only what was actually verified)

- [x] Every new/changed endpoint declares realm, permission and (if sensitive) fresh-MFA
- [x] No role sees data it should not (factory DTOs have no money/PII; own/assigned scoping server-side)
- [ ] Money, stock, order/payment state decided by the backend only; idempotent where retried
- [x] Sensitive writes audited without secrets in the audit row
- [ ] Input validated server-side; client checks are only a convenience
- [x] Migration is additive or has a rollback note; applied migrations untouched
- [x] OpenAPI snapshot, contracts client and generated docs regenerated
- [x] All user-visible text is Vietnamese and lives in messages/*.json
- [ ] Layout checked at 320, 768, 1440 px and keyboard/focus order — public pages (login, forgot, reset) checked, no horizontal overflow at 320/768/1440; **signed-in pages NOT checked, keyboard/focus order NOT checked**
- [ ] Nothing presented as working that is mocked or a placeholder
- [x] ADR / DECISION_LOG updated for any architectural change

## Human decision

Decision: PENDING  By:  Date:

Notes:

Verified by test (`backend/api/test/integration/staff-accounts.test.ts`, 14 tests, + `temporary-password.test.ts`, 2): permission denial for non-OWNER roles, forced-change guard, last-owner and self protection, session revocation, audit rows without secrets. Server-side input validation covered by DTOs + tests. Client checks are convenience only.
