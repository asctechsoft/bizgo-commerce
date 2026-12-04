# DP-001 Context — Staff accounts, forced password change, forgot/reset password

Stage 2 · Build Context. Written after PLAN.md is approved; keep it short and exact.

## Files read before coding

- `backend/api/src/auth/*` — guard, session, password, MFA flow
- `backend/api/src/admin/admin.{controller,service}.ts` — where the old read-only `users` list lived
- `docs/decisions/ADR-0002-auth-session-otp-rbac.md` — roles, MFA, step-up
- `web/backoffice/src/components/{AuthGate,AdminShell,ConfirmDialog}.tsx` — shell + dialog pattern
- `backend/api/test/integration/*` — `createTestApp()` helpers

## Existing patterns reused

Existing `PasswordService`, `SessionService.revokeAllForUser`, `@RequireFreshMfa` + inline ActionError step-up, `AuditService`, `ConfirmDialog`, `Field`/`TextInput` from `@bizgo/ui-web`.

## Data and API surface touched

- Tables / columns: `users.must_change_password`
- Endpoints: see README
- Permissions / roles: `user:manage`, `role:manage` (OWNER)
- Error codes: `PASSWORD_CHANGE_REQUIRED` (403), `ACCOUNT_PROTECTED` (409), existing `EMAIL_OR_PHONE_TAKEN`, `OTP_DELIVERY_NOT_CONFIGURED`
- UI routes and message namespaces: `/admin/{accounts,account,forgot-password,reset-password,login}`; `accounts`, `forgot`, `reset`, `errors.codes`, `toast`

## Invariants that must still hold afterwards

<!-- e.g. factory DTOs never carry money; last OWNER cannot be removed; backend owns totals -->
