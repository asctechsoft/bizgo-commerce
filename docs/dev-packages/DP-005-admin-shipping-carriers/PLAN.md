# DP-005 Plan — Admin shipping carriers

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat, 2026-12-07 ("bổ sung tính năng để có thể thêm được các bên vận chuyển").

## Goal

The owner (and SALES_CS) can maintain a list of shipping partners under "Giao hàng & Vận đơn" in the back office. When handing an order over, staff pick a carrier from that list and type only the tracking code, instead of typing the carrier name every time.

## Scope

In scope:

- `carriers` table, `shipments.carrier_id` (migration M009), name snapshot kept on the shipment.
- `GET/POST/PATCH /v1/admin/carriers`, audit, permissions.
- Ship validation: use a listed carrier once at least one is active; free text only while the list is empty.
- `/admin/shipping` screen and the picker in the order hand-over form.

Out of scope (and why):

- Carrier API integration, auto-created waybills/tracking codes, tracking links, fee tables: blocked on **D05** (carriers/fee source not chosen) and needs contracts/tokens from a carrier.
- Seeding any carrier: CLAUDE.md forbids inventing carriers or shipping fees.
- Hard delete: shipments reference carriers; deactivate instead.

## Business rules and constraints that apply

- "no invented … actual registered seller or shipping/carrier fee" (CLAUDE.md) → the list starts empty.
- Business rules belong to the backend → the "must use the list" rule is enforced in `OrdersService.transition`, not only in the UI.
- Money-sensitive/state writes audited; SHIP keeps its existing idempotent, transactional flow (ADR order lifecycle).

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Data + API | 8 integration tests pass (CRUD, duplicate name, ship rules, snapshot, permissions, audit) | prisma, carriers.service, controllers, orders.service, contracts |
| 2 | Admin UI | `/admin/shipping` add/edit/deactivate works; hand-over form shows the picker | backoffice page, order detail page, AdminShell, messages |

## Risks and unknowns

- Behaviour change: once the first carrier is added, free-text shipping is rejected (intended; documented in ADR-0024).
- Existing shipments have `carrier_id = NULL` (text snapshot only).

## Test plan

Permission (ACCOUNTANT read-only, customer rejected), audit row, ship rule before/after the first carrier, snapshot survives rename, deactivated carrier rejected, duplicate names (case/space-insensitive).
