# DP-004 Context — Storefront account overview and address book

Stage 2 · Build Context.

## Files read before coding

- `prisma/schema.prisma` (Address) and `backend/api/src/me/*` — existing per-user address CRUD and default handling.
- `backend/api/src/commerce/orders.service.ts` — `shipAddressSnapshot` and delivery province check.
- `packages/contracts/src/index.ts` — Address, OrderListItem, OrderSummaryCounts.
- `web/storefront/src/components/{AccountOverview,AddressesView,AddressForm,CheckoutView,OrdersView}.tsx`.

## Existing patterns reused

- `useLoad`, `browserApi`, `ApiErrorBox`, toasts via `useNotify`; `Chip`/`Thumb`/`useLabels` from OrdersView (now exported); order groups from `orders.summary()`.

## Data and API surface touched

- Tables / columns: `addresses.label, building, delivery_note, allow_call, latitude, longitude` + two CHECKs (M008).
- Endpoints: `POST /v1/me/addresses`, `PATCH /v1/me/addresses/:id` (new optional fields).
- Permissions / roles: customer realm, own addresses only.
- Error codes: `VALIDATION_ERROR` (half or out-of-Vietnam pin), `NOT_FOUND` (foreign address).
- UI routes and message namespaces: `/tai-khoan`, `/tai-khoan/dia-chi`, checkout address form; `account.*`, `address.*`, `toast.*`.

## Invariants that must still hold afterwards

- Addresses never leak across users; delivery feasibility stays server-side; order snapshots are immutable copies; default cannot be switched off, only moved.
