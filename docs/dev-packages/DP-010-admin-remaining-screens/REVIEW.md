# DP-010 Review — Remaining back-office screens (wholesale price, promotions, channels, agents, quotes, support, sales reports, period exports)

Stage 5 · Review, then stage 6 · human decision.

## AI review summary

Reviewed: <!-- commit range -->

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| 1 | | | fixed in <hash> / accepted because … / deferred to … |

## Checklist (tick only what was actually verified)

- [ ] Every new/changed endpoint declares realm, permission and (if sensitive) fresh-MFA
- [ ] No role sees data it should not (factory DTOs have no money/PII; own/assigned scoping server-side)
- [ ] Money, stock, order/payment state decided by the backend only; idempotent where retried
- [ ] Sensitive writes audited without secrets in the audit row
- [ ] Input validated server-side; client checks are only a convenience
- [ ] Migration is additive or has a rollback note; applied migrations untouched
- [ ] OpenAPI snapshot, contracts client and generated docs regenerated
- [ ] All user-visible text is Vietnamese and lives in messages/*.json
- [ ] Layout checked at 320, 768, 1440 px and keyboard/focus order
- [ ] Nothing presented as working that is mocked or a placeholder
- [ ] ADR / DECISION_LOG updated for any architectural change

## Human decision

Decision: <!-- APPROVED / CHANGES REQUESTED -->  By: <!-- name --> Date: <!-- date -->

Notes:
