# DP-002 Context — Storefront catalogue cards with sale price and discount from back-office data

Stage 2 · Build Context. Written after PLAN.md is approved; keep it short and exact.

## Files read before coding

- `backend/api/src/catalog/catalog.service.ts` — public list/detail
- `backend/api/src/commerce/{pricing.engine,variants-admin.service}.ts` — price resolution and setter
- `packages/db/scripts/dev-fixtures.ts`, `src/fixtures/*` — demo data
- `web/storefront/src/{components/ProductCard.tsx,app/danh-muc/page.tsx,components/AddToCart.tsx}`
- `web/backoffice/src/components/VariantsPanel.tsx`
- `docs/decisions/ADR-0010-pricing-quotes-promotions.md`

## Existing patterns reused

`resolveUnitPrice` rule selection (now shared through `liveRule`), `vndToJson`, existing price exclusion constraint, audit service.

## Data and API surface touched

- Tables / columns: `price_rules.compare_at_vnd`
- Endpoints: see README
- Permissions / roles: `price:write` (OWNER), step-up MFA
- Error codes: `VALIDATION_ERROR` for original price not above price / overlap
- UI routes and message namespaces: `/danh-muc`, `/san-pham/[slug]`, back-office SKU panel; `catalog`, `product`, `variants`

## Invariants that must still hold afterwards

- Orders/quotes charge `unit_price_vnd` only.
- Public and factory DTOs carry no cost or margin.
- Price windows for the same variant/quantity break never overlap.
