# DP-011 Context — Staff MFA reset and break-glass recovery

Stage 2 · Build Context.

## Files read before coding

- backend/api/src/admin/staff.service.ts, admin.controller.ts — reset-password pattern (self refusal, audit, session revoke)
- backend/api/src/auth/owner-bootstrap.ts, src/cli/owner-bootstrap.ts — CLI pattern and SYSTEM_CLI audit
- backend/api/test/helpers/app.ts (completeMfa) — enrol and verify in tests
- web/backoffice accounts page and AccountsParts — menu, dialogs, audit labels
- scripts/dev-stack.mjs — build and start flow

## Existing patterns reused

- `RequireFreshMfa(300)`, `user:manage`, `AuditService.record`, `SessionService.revokeAllForUser`.

## Data and API surface touched

- Tables / columns: deletes the `mfa_credentials` row; revokes `sessions`; writes `audit_logs`.
- Endpoints: POST /v1/admin/users/:id/reset-mfa.
- Permissions / roles: `user:manage` (OWNER) + fresh MFA.
- Error codes: ACCOUNT_PROTECTED (self), INVALID_STATE_TRANSITION (no MFA enrolled), NOT_FOUND.
- UI routes and message namespaces: /admin/accounts, `accounts`, `toast`.

## Invariants that must still hold afterwards

- The password is never changed or revealed by an MFA reset.
- No secret or recovery code appears in audit rows.
- The reset account must enrol a new factor before any admin API works again.
