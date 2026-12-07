# DP-007 Plan — Admin customers screen

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat, 2026-12-07.

## Goal

Staff open "Khách hàng" and see every customer who registered and signed in on the storefront, split into who has bought and who has not, who is new (account under 30 days) and who has been around longer, with search, filters, counters, a conversion ratio and a quick view of one customer's orders.

## Scope

In scope:

- Read-only API: list (tab, type, search, paging), summary counters, detail with the latest orders.
- Back-office screen `/admin/customers`, quick-view drawer, Vietnamese messages. The menu entry stops being a placeholder.

Out of scope (and why):

- Export to Excel: personal-data export needs an owner decision on who may do it.
- Edit/lock customer, "Đại lý" type, customer codes, avatar photos, per-customer growth percentages: the data model has none of them; showing them would be invented data.
- Wholesale approval flow: separate feature (BRD wholesale:review).

## Business rules and constraints that apply

- "Never silently claim a feature working if backend call is mocked" (CLAUDE.md): every number is computed from real rows.
- Purchase = at least one order that is not test and not DRAFT/CANCELLED/FAILED/RETURNED (same rule as the dashboard sales).
- New customer = account created within the last 30 days; established = 30 days or more.
- Contact details are personal data: masked unless the caller holds `pii:read`; search by email/phone only with `pii:read`.

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Backend | 4 integration tests pass (segmentation, exclusion of staff/unverified, detail, permissions, masking) | admin service/controller, contracts, OpenAPI |
| 2 | Admin UI | list, tabs, filters, KPI cards, drawer render with real data | backoffice page, components, messages |

## Risks and unknowns

- Counting `groupBy` per page of ids is fine for thousands of users; at millions a materialised counter would be needed.
- A customer who registers but never verifies is not listed (status PENDING_VERIFICATION).

## Test plan

Permission (401 customer realm, 403 without order:read:all), segmentation boundaries, test/cancelled orders excluded, pagination metadata, no cost/margin keys in payload, masking helpers.
