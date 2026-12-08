# DP-009 Context

## Files read

- `backend/api/src/admin/staff.service.ts`, `staff.dto.ts`, `admin.controller.ts` (users, roles, audit), `auth/auth.service.ts` (session summary), `auth/session.service.ts` (permission loading)
- `prisma/schema.prisma`: Role, Permission, RolePermission, UserRole, AuditLog, UserStatus
- `packages/shared/src/permissions.ts`, `enums.ts` (ROLE_REALM, MFA_REQUIRED_ROLES)
- `web/backoffice/src/app/admin/accounts/page.tsx` (current screen), `components/AdminShell.tsx`, `AuthGate.tsx`, `ConfirmDialog.tsx`, dashboard page

## Invariants that must still hold

- Owner-only account management (`user:manage`), last-OWNER guard, no self role/status change.
- One-time temporary password is shown once and never stored; audit rows never contain it.
- Factory roles never see price/cost permissions (FACTORY_FORBIDDEN_PERMISSIONS test).
