# DP-006 Context — Admin: add products and categories

Stage 2 · Build Context.

## Files read before coding

- `prisma/schema.prisma` (Category, Product, ProductVariant) and migration m001 triggers (source_* immutability)
- `backend/api/src/catalog/{catalog.service,product-admin.service,catalog.dto}.ts`, `admin/admin.controller.ts`
- `backend/api/src/commerce/variants-admin.service.ts` and `VariantCreateDto` (packaging = variants)
- `web/backoffice/src/app/admin/catalog/products/page.tsx`, `components/AdminShell.tsx`, `VariantsPanel.tsx`

## Existing patterns reused

Service + `AuditService.record(…, tx)`; DP-005 carriers page layout; `Field/TextInput/SelectInput`; `useNotify`.

## Data and API surface touched

- Tables / columns: none changed (additive rows only).
- Endpoints: `POST/PATCH /v1/admin/categories`, `POST /v1/admin/products`.
- Permissions / roles: `catalog:write` (OWNER only today).
- Error codes: `VALIDATION_ERROR`, `NOT_FOUND`.
- UI routes and message namespaces: `/admin/catalog/categories`, `/admin/catalog/products/new`, `/admin/[section]`; `categories`, `newProduct`, `planned`.

## Invariants that must still hold afterwards

- New products are DRAFT; activation still requires a sellable SKU.
- Category of a product never changes after creation.
- Public catalogue shows only ACTIVE categories and ACTIVE products' prices.
