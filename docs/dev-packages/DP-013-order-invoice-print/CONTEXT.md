# DP-013 Context — Order invoice print

Stage 2 · Build Context. Written after PLAN.md is approved; keep it short and exact.

## Files read before coding

- web/backoffice/src/components/OrderDrawer.tsx, orders/[id]/page.tsx — current print buttons
- web/backoffice/src/components/SideDrawer.tsx, globals.css — old data-print-area rules
- packages/contracts/src/index.ts — AdminOrderDetail, StoreProfile

## Existing patterns reused

`api.admin.settings.store.get` (DP-012), `dateTimeText`/`vndText`, existing `orders.*` messages.

## Data and API surface touched

- Tables / columns: none
- Endpoints: GET /v1/admin/orders/:id, GET /v1/admin/settings/store (read only)
- Permissions / roles: orders read; settings:write for shop header (else fallback)
- Error codes: 403 on store profile ignored
- UI routes and message namespaces: /admin/orders, /admin/orders/[id]; `orders.invoice.*`

## Invariants that must still hold afterwards

- Backend owns totals; invoice never recomputes.
- No factory/margin data on the invoice (`financial` is not printed).
