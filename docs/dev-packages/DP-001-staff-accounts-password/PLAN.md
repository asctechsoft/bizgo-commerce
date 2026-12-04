# DP-001 Plan — Staff accounts, forced password change, forgot/reset password

Stage 1 · Plan & Task Decomposition. Approved by: _pending human approval (work was done at the owner's request on 2026-12-01: "forgot password, first-login change, role assignment, many accounts")_

## Goal

The OWNER can create staff accounts with a role, lock/unlock them and issue a temporary password. A staff member given a temporary password must choose their own before doing anything else, can change it later from their account page, and can start a reset from the login screen when they forgot it.

## Scope

In scope:

- Forced password change flag + guard rule
- Staff CRUD (create, update role, lock, unlock, reset password) with RBAC, step-up MFA, audit, self/last-owner protection
- Admin UI: accounts page, account page (change password), forgot/reset pages, forced-change screen
- Tests, OpenAPI, contracts, i18n

Out of scope (and why):

- Real delivery of reset links — needs provider, D15
- MFA recovery — D20
- Per-permission role editor — role catalogue is fixed (ADR-0002/0019)
- Factory/customer account management UI — separate flows

## Business rules and constraints that apply

- Backend owns authorization; server-side resource scoping (CLAUDE.md).
- OWNER/ACCOUNTANT MFA mandatory (ADR-0002); only OWNER has `user:manage` / `role:manage`.
- Secrets never in logs/audit; money/commercial data untouched.

## Slices

Each slice ships on its own: code + migration + tests + OpenAPI/contracts/i18n, small commit.

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Schema + forced-change guard | Flagged session gets 403 `PASSWORD_CHANGE_REQUIRED` except change/logout/session | prisma, auth |
| 2 | Staff API | OWNER creates/locks/resets; others get 403; last OWNER protected | admin/staff.* |
| 3 | Admin UI | Accounts, account, forgot, reset, forced-change screens in vi | web/backoffice |
| 4 | Tests + docs | 16 new tests green; gate PASS; ADR-0019 | tests, docs |

## Risks and unknowns

Account takeover via reset flow (generic responses, token single-use, sessions revoked); owner lock-out (last-owner protection); temp password exposure (shown once, hashed at rest).

## Test plan

Permission matrix per role, state/protection rules, audit without secrets, session revocation, responsive 320/768/1440 on public pages.
