# DP-008 Context

## Files read

- `backend/api/src/commerce/dashboard.service.ts` (day buckets, `NON_SALES_STATUSES`), `commerce.controllers.ts` (admin routes, permissions), `commerce.dto.ts`
- `prisma/schema.prisma`: `Order`, `OrderItem`, `OrderFinancial`, `Category`, `SalesChannel`
- `backend/api/src/commerce/orders.service.ts` (how the cost snapshot is written)
- `web/backoffice/src/components/DashboardCharts.tsx` (inline-SVG chart pattern), `app/admin/[section]/page.tsx` (placeholder to replace)

## Pattern reused

Raw SQL aggregates with Vietnam-day bucketing (as the dashboard), contracts client method, `Panel` / `NoData` building blocks.

## Invariants that must still hold

- Backend computes every figure; the browser only formats and lays out.
- No cost or margin leaves the API without `margin:read`.
- Nothing is invented: no carrier fee, no operating cost, no status per day.
