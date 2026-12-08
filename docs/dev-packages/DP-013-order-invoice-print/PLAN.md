# DP-013 Plan — Order invoice print

Stage 1 · Plan & Task Decomposition. Approved by: <!-- name + date before implementation starts -->

## Goal

Staff press "In đơn" on the order quick view or the order detail page and get a proper A4 invoice (shop header, receiver, items, totals, payment/COD amount to collect, signature boxes). Before, the print output was blank because the generic "print only this area" CSS broke with the new app shell.

## Scope

In scope:

- Print-only `InvoicePrint` component (portal under body) + pure `buildInvoice` projection
- Replace `data-print-area` CSS with `[data-invoice-root]` print rules, `@page` A4
- Wire both print buttons; Vietnamese strings under `orders.invoice`
- Mock-style layout (logo, green title pill, tinted table header, COD-due pill) in `InvoiceSheet`, shared by print and by a new preview page `/admin/orders/[id]/invoice`

Out of scope (and why):

- Legal VAT / e-invoice: seller legal identity is an unresolved owner decision; nothing invented
- PDF generation / emailing: browser print only
- Mock buttons "Tải PDF" / "Gửi cho khách": no PDF/email backend exists (save-as-PDF is the browser print dialog); mock "Ghi chú" and "Hình thức giao hàng" omitted: the order DTO has no such fields and none are invented

## Business rules and constraints that apply

- CLAUDE.md: backend owns totals; the client prints backend values and never recomputes them.
- CLAUDE.md: no invented legal status / registered seller / carrier fee. Shop lines come only from the owner-filled store profile; shipping with MANUAL_QUOTE prints "Báo sau".
- PII masking (pii:read) is respected: masked address prints with a note.

## Slices

Each slice ships on its own: code + migration + tests + OpenAPI/contracts/i18n, small commit.

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Invoice print | Print preview of an order shows one A4 invoice, nothing else | `lib/invoice.ts`, `components/InvoicePrint.tsx`, `globals.css`, `OrderDrawer.tsx`, `orders/[id]/page.tsx`, `messages/vi.json` |

## Risks and unknowns

- Print CSS depends on `body:has()` (Chrome/Edge/Safari/Firefox 121+).
- Non-owner staff cannot read store profile (403 swallowed).

## Test plan

- Unit: `web/backoffice/test/invoice.test.ts` (totals kept, shop fallback, COD due, manual-quote shipping, masked PII).
- Manual: print preview from drawer and detail page (A4, multi-page item list).
