# DP-012 Context — Admin settings hub and store profile

Stage 2 · Build Context.

## Files read before coding

- `backend/api/src/commerce/settings.service.ts` — the `settings` key/value table and its safe-default convention (ADR-0013).
- `prisma/schema.prisma` (`Setting`) — `key` PK, JSON `value`, `updatedBy`; no migration needed.
- `backend/api/src/admin/staff.service.ts`, `admin.controller.ts`, `staff.dto.ts` — route, DTO, permission and audit pattern.
- `backend/api/src/infra/audit.service.ts` — `record(entry, tx)`.
- `web/backoffice/src/app/admin/[section]/page.tsx` — the "Sắp có" placeholder this replaces.
- `web/backoffice/src/components/AvatarMenu.tsx` — theme switch moved into `lib/use-theme.ts`.

## Existing patterns reused

- Staff admin endpoints (permission decorator, DTO validation, audit in the same transaction).
- `SideDrawer`/`Select`/`useNotify`/`Field` styling of the other admin screens.

## Data and API surface touched

- Tables / columns: `settings` rows `store.name|short_name|description|phone|email|address|website` (no schema change).
- Endpoints: `GET /v1/admin/settings/store`, `PUT /v1/admin/settings/store`.
- Permissions / roles: `settings:write` (OWNER).
- Error codes: existing `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403).
- UI routes and message namespaces: `/admin/settings`, `settings.*`, `toast.settingsSaved`.

## Invariants that must still hold

- Factory DTOs and the storefront never receive this data (no public endpoint added).
- No contact data is preset; empty means "not entered".
- Audit never contains the contact values.
- The theme choice stays in `localStorage` only (per browser).
