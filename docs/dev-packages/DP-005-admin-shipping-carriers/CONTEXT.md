# DP-005 Context — Admin shipping carriers

Stage 2 · Build Context.

## Files read before coding

- `backend/api/src/commerce/orders.service.ts` — SHIP branch of `transition` (shipment creation, stock consumption)
- `backend/api/src/commerce/commerce.controllers.ts`, `commerce.dto.ts` — admin routes and DTO style
- `backend/api/src/commerce/variants-admin.service.ts` — audit-in-transaction pattern
- `packages/shared/src/permissions.ts` — existing `shipment:manage`
- `web/backoffice/src/app/admin/inventory/page.tsx`, `orders/[id]/page.tsx`, `components/AdminShell.tsx` — page/nav patterns
- `docs/decisions/DECISION_LOG.md` D05 (carriers blocked)

## Existing patterns reused

`VariantsAdminService`-style service with `AuditService.record(…, tx)`; `Field/TextInput/SelectInput` from ui-web; `ActionError`, `useNotify` toasts; per-file cloned test DB.

## Data and API surface touched

- Tables / columns: new `carriers`; `shipments.carrier_id` (nullable FK).
- Endpoints: `GET/POST/PATCH /v1/admin/carriers`; `POST /v1/admin/orders/:id/ship` now takes `carrierId` or `carrier`.
- Permissions / roles: read `order:read:all`; write `shipment:manage` (OWNER, SALES_CS).
- Error codes: `VALIDATION_ERROR` (duplicate, missing/inactive carrier), `NOT_FOUND`.
- UI routes and message namespaces: `/admin/shipping` (`carriers`), toasts `carrier*`, `orders.carrierPick/carrierSetup`.

## Invariants that must still hold afterwards

- Shipment keeps the carrier **name** as text; history never changes when a carrier is renamed.
- SHIP still consumes stock exactly once and stays idempotent.
- No carrier or fee is invented by the system.
