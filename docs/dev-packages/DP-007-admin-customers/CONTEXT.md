# DP-007 Context — Admin customers screen

Stage 2 · Build Context.

## Files read before coding

- prisma/schema.prisma (User, Identity, UserRole, Order) — what a customer is and what is stored
- backend/api/src/commerce/orders.service.ts (adminList/adminWhere) — list, search and PII masking pattern
- backend/api/src/commerce/dashboard.service.ts — NON_SALES_STATUSES rule
- web/backoffice/src/app/admin/orders/page.tsx, OrderDrawer.tsx, OrdersCharts.tsx — UI pattern copied
- packages/shared/src/permissions.ts — which roles hold order:read:all and pii:read

## Existing patterns reused

- `Paginated` envelope, `useLiveSearch`, `useLive`, `SideDrawer`, tab pills, pagination block from the orders screen.

## Data and API surface touched

- Tables / columns: none written; reads users, identities, user_roles, orders.
- Endpoints: GET /v1/admin/customers, /summary, /:id.
- Permissions / roles: `order:read:all` (OWNER, SALES_CS, ACCOUNTANT); contacts unmasked only with `pii:read`.
- Error codes: NOT_FOUND (unknown id or a staff account), VALIDATION_ERROR (bad query).
- UI routes and message namespaces: /admin/customers, `customers`.

## Invariants that must still hold afterwards

- Staff and factory accounts never appear as customers.
- Money shown to staff is only what the customer paid (order totals); no cost, margin or supplier data in these payloads.
- Test, draft, cancelled, failed and returned orders never count as purchases.
