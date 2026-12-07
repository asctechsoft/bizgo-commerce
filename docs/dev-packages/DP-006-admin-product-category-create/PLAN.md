# DP-006 Plan — Admin: add products and categories, open the whole menu

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat, 2026-12-07.

## Goal

Staff can add a category, add a product in a category together with its packaging types (variants), and every menu entry opens. Until now only the 82 source products could be edited.

## Scope

In scope:

- Category create / rename / reorder / show-hide; product create (DRAFT); new-product screen with packaging rows.
- "Thêm sản phẩm" and "Nhóm hàng" entry points on the product list; menu links for all entries.
- One honest "not built" page for menu entries that have no back-office screen yet.

Out of scope (and why):

- Building the placeholder screens (wholesale pricing, channels, customers, agents, payments, revenue, reports, settings): each is its own feature with backend work.
- Prices / stock at creation: no invented commercial data; they go through the existing price and inventory flows and the SKU gate.
- Moving a product to another category: blocked by the provenance trigger (ADR-0009).
- Deleting categories or products: hide/archive only.

## Business rules and constraints that apply

- "no invented SKU, size, price, inventory…" (CLAUDE.md): SKU, label, unit are typed by staff; nothing is pre-filled.
- Backend owns state: new products are DRAFT and the SKU gate decides activation.
- Audit for catalogue writes.

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Backend | 7 integration tests pass (create/rename/hide category, create product, duplicates, gate, permissions) | catalog services, admin controller, contracts |
| 2 | Admin UI | category page, new-product page, list buttons, all menu items open | backoffice pages, AdminShell, messages |

## Risks and unknowns

- Product + packaging creation is two steps, not atomic (documented; failure opens the product page).
- `source_index` ≥ 1001 changes the displayed reference code (BIZ-1001).
- Placeholder pages must not be mistaken for finished features: they state it.

## Test plan

Permission (ACCOUNTANT 403, customer 401), audit rows, duplicate names ignoring diacritics, slug stability on rename, hidden category leaves the public list, new product not sellable and cannot be activated without a SKU.
