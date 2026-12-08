# DP-011 Plan — Staff MFA reset and break-glass recovery

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat ("oki làm đi"), 2026-12-08.

## Goal

A staff member who lost their phone and their recovery codes can get back in: an OWNER resets their second factor in the Accounts screen. If the OWNER is the one locked out, an operator with server access runs one audited command. Also: building on another machine works without manual `install` / `db:generate` steps.

## Scope

In scope:

- `POST /v1/admin/users/:id/reset-mfa` (OWNER, fresh MFA), UI action in Accounts, audit `staff.mfa_reset`.
- CLI `pnpm mfa:reset` (audit `auth.mfa_reset_cli`).
- `dev-stack build` preflight: install on stale lockfile, regenerate Prisma client when the schema changed.
- Password recovery of an account with a second factor also asks for the authenticator or a recovery code (ADR-0028); no default dev OWNER account.

Out of scope (and why):

- Email/SMS based self-service MFA recovery: a weaker channel than the factor it replaces (needs an owner decision).
- Regenerating recovery codes while signed in; hardware keys / passkeys.

## Business rules and constraints that apply

- MFA stays mandatory for OWNER and ACCOUNTANT (ADR-0002/ADR-0019).
- Audit for security-sensitive writes; secrets never logged.
- D20 "MFA recovery process" was BLOCKED; the owner approved this approach.

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | API + CLI | 5 integration tests pass | staff service, controller, auth/mfa-reset, cli |
| 2 | Accounts UI | menu action, confirmation dialog, audit label | backoffice accounts, messages |
| 3 | Build preflight | a fresh machine or changed schema builds with one command | scripts/dev-stack.mjs |

## Risks and unknowns

- A compromised OWNER session with fresh MFA could reset another OWNER's factor; mitigated by audit and the step-up window.

## Test plan

Permission (403 non-owner, step-up required), self/unknown/customer/no-MFA refusals, sessions revoked, audit without secrets, re-enrolment gives a new secret, CLI path.
