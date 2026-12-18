# DP-014 Plan — OWNER/staff self-service MFA recovery with 48h delay

Stage 1 · Plan & Task Decomposition. Approved by: <!-- name + date before implementation starts -->

## Goal

An OWNER (or other MFA-required staff) who lost the authenticator and every recovery code can get back in without anyone running a server command: from the sign-in screen they start a recovery with e-mail + password, receive a warning e-mail with a cancel link, wait 48 hours, then confirm with the password again and enrol a new authenticator.

## Scope

In scope:

- ADR-0031, migration M011 (`mfa_recovery_requests`), `MfaRecoveryService`, four public auth routes (request, status, cancel, complete), e-mail kinds for the warning and the completion notice, auto-cancel after a successful MFA sign-in.
- Backoffice: "Mất ứng dụng xác thực?" link on the code step, request page, and `/admin/mfa-recovery?token=` page (status, cancel, complete).
- Integration tests, OpenAPI, contracts client methods.

Out of scope (and why):

- Second OWNER approval, backup e-mail, SMS (no provider, D15; one OWNER today).
- Regenerate recovery codes while signed in (separate small slice).
- Storefront customers (no second factor).

## Business rules and constraints that apply

- Owner decision in chat 2026-12-18: wait 48 hours and warn by e-mail (ADR-0031).
- ADR-0027 (break-glass CLI stays), ADR-0028 (password reset needs the factor), CLAUDE.md: backend owns the rule, audit security-sensitive writes, no account enumeration, tests mandatory.

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Schema, service, routes, mail kinds | request→wait→complete works in tests; cancel/auto-cancel/expiry/replacement tested | prisma, backend/api/src/auth, contracts |
| 2 | Backoffice screens | link on the code step, request and token pages work in the browser | web/backoffice |

## Risks and unknowns

- Mailbox + password is enough to finish if the real owner never reads the alert (accepted by owner, documented in ADR-0031).
- Needs SMTP configured; without it the request answers 503.
- Sending the e-mail is not inside the database transaction: a failed send must not leave a request the person cannot learn about (we roll the row back).

## Test plan

Permission/scope (customers and non-MFA staff get the same 202, nothing created), wrong password creates nothing, state transitions (too early → 409, cancelled, expired, replaced, completed once), auto-cancel on MFA sign-in, audit rows, session revoke, post-recovery sign-in forces enrolment, rate limits, token stored hashed.
