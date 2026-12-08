# DP-008 Plan — Admin revenue & profit report

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat (screens "Doanh thu & Lợi nhuận", empty and with-data), 2026-12-07.

## Goal

Staff with order access open "Doanh thu & Lợi nhuận" and see, for a chosen date range and sales channel: net revenue, gross profit, order count, average order value and margin (each compared with the previous window of the same length), revenue over time, revenue by product group, the most profitable products, cost of goods / deductions, and a day-by-day table that can be exported. With no orders in range the screen shows a clear empty state with next steps.

## Scope

In scope:

- Read-only API `GET /v1/admin/revenue/report?from&to&channel`.
- Back-office screen `/admin/revenue` (replaces the "Sắp có" placeholder), empty state with the supplied illustration, charts drawn as inline SVG, CSV export of the day table.

Out of scope (and why):

- Real `.xlsx` export: a spreadsheet library is a new dependency; CSV opens in Excel and is built from the same data.
- "Phí vận chuyển" and "Chi phí khác" cost lines from the mock-up: the real carrier cost and other operating costs are not recorded anywhere (CLAUDE.md: no invented carrier fee). Not shown.
- "Trạng thái: Hoàn tất" per day and "Tạo đơn hàng" button: no such concept / no staff order creation exists.
- Period over period for the category and product panels.

## Business rules and constraints that apply

- Sales = orders that are not test and not DRAFT/CANCELLED/FAILED/RETURNED (`NON_SALES_STATUSES`, same rule as dashboard and customers).
- Net revenue = `subtotal_vnd - discount_vnd` (shipping fee is pass-through, not revenue).
- Profit = net revenue − cost snapshot taken at order time (`order_financials.cost_snapshot_vnd`). An order with any SKU lacking a supplier cost has no snapshot: it counts in revenue but NOT in profit, and the response says how many orders were costed. No cost is ever guessed.
- Profit, margin, cost of goods and per-product profit need `margin:read`; without it they are returned as null (`profitVisible=false`).
- Day buckets are Vietnam calendar days (UTC+7). Range at most 366 days.
- Returns = total of RETURNED non-test orders in range (shown as a deduction, they are not in revenue).

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Backend | integration tests pass (aggregation, channel filter, exclusions, missing cost, permission, validation) | revenue service, controller, DTO, contracts, OpenAPI |
| 2 | Admin UI | empty state and data state render from the real endpoint | backoffice page, charts, messages, public asset |

## Risks and unknowns

- Supplier costs are not seeded (owner decisions D02/D04), so on a fresh install profit is empty by design; the UI must say "chưa có giá vốn", not 0.
- Category revenue sums order lines and ignores order-level discount (shown as an approximation in the label).

## Test plan

Permission (401 customer realm, 403 without order:read:all, margin hidden without margin:read), exclusion rules, channel filter, partial cost coverage, previous-window comparison, range validation, day zero-fill.
