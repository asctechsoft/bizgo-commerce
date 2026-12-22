# DP-016 Plan — Automatic shipping fee by distance

Stage 1 · Plan & Task Decomposition. Approved by: pending human approval

## Goal

A customer sees the shipping fee at checkout and on the order, computed from the shop to the delivery point by km with the owner's tariff, and staff no longer type the fee for orders that got one.

## Scope

In scope:

- Owner tariff settings, distance service (road with straight-line fallback), fee in quote/order/payment, distance on the order, checkout/order/back-office display, tests, ADR-0033.

Out of scope (and why):

- Carrier API pricing and waybills (D05, no contract). Per-zone or per-weight tariffs and cold-chain surcharges (owner has not defined them). Cross-checking the pin against the typed address.

## Business rules and constraints that apply

CLAUDE.md: "no invented ... shipping/carrier fee" and "price ... shipping feasibility ... belong to backend". Hence: no default tariff, the server computes the fee, the client never sends it, and an incomplete tariff means no automatic fee.

## Slices

Each slice ships on its own: code + migration + tests + OpenAPI/contracts/i18n, small commit.

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Tariff, distance, fee, order columns | Quote and order carry the fee; payment amount equals total; tests pass | `prisma`, `backend/api/src/commerce`, `src/admin` |
| 2 | Storefront and back-office UI | Customer sees km and fee; owner edits tariff; manual fee form hidden for automatic fees | `web/storefront`, `web/backoffice` |

## Risks and unknowns

Money-sensitive: fee is re-priced inside the order transaction from a stored distance (no map call in the transaction). Public map services are fair-use only. Tariff figures and the origin point are BLOCKED on the owner.

## Test plan

Permission (OWNER only), audit row, price (formula, free threshold, max km, fallbacks, tariff change and pin change after quote), payment amount equals total, provider failure fallback, no network in tests. Responsive check of the panel still to do.
