# DP-010 Plan — Remaining back-office screens

Stage 1 · Plan & Task Decomposition. Approved by: <!-- name + date: owner approves this plan before slice 1 starts -->

## Goal

Every menu entry of the back office opens a real screen, styled like the Customers screen (KPI cards, filters, table, row actions, detail panel), with the features that belong to that tab, backed by real API calls. Today six entries (`wholesalePricing`, `channels`, `agents`, `payments`, `reports`, `settings`) are honest "planned" placeholders, and Quotes/Support/Shipping/Inventory exist but are thinner than the Customers screen. Also: dark/light theme (done in DP-009 follow-up, see Slice 0).

## Scope

In scope, one slice each (see table). Each screen reuses the Customers layout components rather than copying them.

Out of scope / BLOCKED (nothing is invented; the screen says plainly what is missing):

- **Issuing VAT / e-invoices and tax filings (tờ khai thuế)**: D01 (seller legal entity, invoicing), D14 (VAT inclusive?, rates), D08 (tax fields). We build **period revenue reports** (month/quarter/year) exported as CSV from real order data, labelled "báo cáo nội bộ — không phải hóa đơn hay tờ khai thuế". No invoice numbers, no tax rates, no seller identity.
- **Promotion discount values, limits, margin floor**: D04. The promotions slice builds the mechanism (code, period, scope, usage cap) with the backend enforcing it in checkout quote; no default discount values are seeded.
- **Wholesale tiers/MOQ values**: D04/D08. The slice builds create/edit/audit of `PriceRule` tiers; no tier is pre-filled.
- **Carrier fees**: D05 (already handled in DP-005).
- **Online payment provider**: D06. Payments screen covers COD reconciliation and manual transfer verification only.

## Business rules and constraints that apply

- CLAUDE.md: price/discount/stock/order/payment logic lives in the backend; frontend never trusts totals. Money-sensitive writes use idempotency + transactions + audit (+ outbox).
- Factory DTOs never carry price/cost/margin (unchanged).
- Permissions: use existing codes (`price:write`, `price:read:tier`, `discount:approve`, `wholesale:review`, `quote:approve`, `support:handle`, `report:read`, `payment:verify-transfer`, `settlement:manage`, `settings:write`). A new code (e.g. `promotion:manage`) needs the permission matrix + seed + `FACTORY_FORBIDDEN_PERMISSIONS` review.
- Cost/profit columns only for `margin:read` / `cost:read` (same rule as DP-008).

## Slices

Each slice ships on its own: code + migration + tests + OpenAPI/contracts/i18n, small commit.

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 0 | Dark / light / system theme | Avatar menu switches theme; choice persists; no white flash; unit tests | ui-web tokens, backoffice layout/AvatarMenu |
| 1 | Shared list-screen kit (KPI, filter bar, table, row menu, side panel) extracted from Customers | Customers unchanged visually; new screens consume it | backoffice components |
| 2 | Giá sỉ (wholesale pricing) | Owner/sales create, edit, end-date tier price rules per variant; list with filters; audit; checkout quote uses them (backend test) | `PriceRule` API, pricing engine tests |
| 3 | Khuyến mại (promotions) | Create code/period/scope/usage cap; apply in quote; concurrency test on usage cap; no seeded values | new model + migration, quote service |
| 4 | Kênh bán hàng | Per-channel (retail / wholesale / …) view of orders, revenue, active rules — read-only until D01/D05 decide external channels | dashboard/revenue services |
| 5 | Đại lý sỉ lẻ (agents/wholesale applications) | List applications, approve/reject with reason, role change to WHOLESALE_CUSTOMER, audit; permission tests | wholesale review API |
| 6 | Yêu cầu báo giá | Filters, status workflow, assignee, notes, detail panel on the existing quotes backend | inquiries page + API |
| 7 | Hỗ trợ & khiếu nại | Filters, status/priority, assignee, reply thread, SLA marker only if D07 gives a number | support page + API |
| 8 | Báo cáo bán hàng | Sales by day/product/category/channel; CSV export; profit columns gated by `margin:read` | revenue.service, new report endpoints |
| 9 | Xuất báo cáo kỳ (tháng/quý/năm) | Revenue report per period as CSV/Excel-ready; clearly labelled internal; COD vs transfer split; reconciliation with orders test | report endpoints |
| 10 | Thanh toán (payments) | COD reconciliation + transfer verification screens on existing `Payment` model; idempotent writes; webhook replay untouched | payments API |
| 11 | Cài đặt (settings) | Edit the keys that `Setting` already stores, with audit; no seller identity invented | settings.service |

Order: 0 → 1 → 8/9 (data already exists, highest value) → 2 → 6 → 7 → 5 → 10 → 3 → 4 → 11. Each slice's own CONTEXT/REVIEW is filled when it starts.

## Risks and unknowns

- Slices 3, 5, 10 add money-moving or approval logic: need idempotency, transactions, audit, and an explicit owner approval of rules before merge.
- A shared kit refactor (slice 1) must not regress the Customers screen: screenshot checks at 320/768/1280/1920.
- No browser walkthrough has been possible without TOTP login; visual verification is a human step until a seeded non-MFA test role exists (ACCOUNTANT/SALES_CS login does not need TOTP).

## Test plan

Per slice: permission (403 for other roles), state transitions, audit rows, idempotent replay for writes, price/discount maths, responsive 320–1920, dark-theme contrast spot check. `pnpm gate` before declaring ready; a human approves the package.

## Progress (updated 2026-12-08)

| Slice                                    | State                                                                                           |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 0 Theme                                  | Built, unit-tested, not visually checked                                                        |
| 1 Shared kit                             | Partial: `AccountsParts` (RowMenu, WideModal, tables) reused by new screens; Customers untouched |
| 2 Giá sỉ                                 | Built + 4 integration tests. Management only; checkout still retail (D08)                       |
| 5 Đại lý                                 | Built + test (grant/revoke wholesale role, audit, sessions revoked)                             |
| 6 Báo giá                                | Built + test (search, date range, per-status counts, handler)                                   |
| 8/9 Báo cáo bán hàng + kỳ tháng/quý/năm | Built, CSV export, unit-tested; labelled internal, not invoice/tax                              |
| 3 Khuyến mại | Built: migration M010, quote/order integration, 6 integration tests incl. last-use race. Used count is not restored on cancelled orders (documented deviation) |
| 4 Kênh | Built: read-only retail/wholesale view over the revenue report; external channels blocked on D01/D05 |
| 7 Hỗ trợ (upgrade), 10 Thanh toán, 11 Cài đặt | Not started |
