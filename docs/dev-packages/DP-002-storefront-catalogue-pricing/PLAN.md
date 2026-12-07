# DP-002 Plan — Storefront catalogue cards with sale price and discount from back-office data

Stage 1 · Plan & Task Decomposition. Approved by: _pending human approval (requested by the owner on 2026-12-07)_

## Goal

Staff set a selling price and an optional original price per SKU in the back-office; the storefront catalogue then shows cards with price, struck-through original price and a discount badge, matching the approved design. Everything shown is data entered in the back-office; the percent is derived by the API.

## Scope

In scope:

- Schema: `price_rules.compare_at_vnd` + CHECK
- API: pricing summary on product list/detail, admin price setter with `compareAtVnd` and replace-current semantics
- Back-office SKU price form (original price field, current price line)
- Storefront catalogue cards, sidebar styling, PDP price block
- Tests, OpenAPI, contracts, i18n, ADR-0020

Out of scope (and why):

- Scheduled sales and coupons — need the promotion model of ADR-0010 and owner rules (D04/D05)
- Design banner copy and filter panel — unverified claims / no spec
- Price sort/filter on the storefront

## Business rules and constraints that apply

- Backend owns price and discount; the client never computes totals or the percent (CLAUDE.md).
- No invented prices/discounts: DRAFT items show no price; demo numbers live only in dev fixtures.
- Public DTOs never expose cost or margin (ADR-0008).

## Slices

Each slice ships on its own: code + migration + tests + OpenAPI/contracts/i18n, small commit.

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Schema + admin setter | `compareAtVnd` stored, validated, replaces price in force | prisma, variants-admin |
| 2 | Public API summary | list/detail return pricing, inStock, rounded-down percent | catalog service/dto |
| 3 | Back-office form | Staff can enter price + original price, see current price | VariantsPanel |
| 4 | Storefront | Cards, PDP, sidebar follow the design | ProductCard, danh-muc, AddToCart |
| 5 | Tests + docs | catalogue-pricing tests green; gate PASS | tests, docs |

## Risks and unknowns

Discount shown but not honoured at checkout (mitigated: compare_at never read by quote engine, tested); price change leaving a gap (mitigated: replace-in-transaction); dev fixtures overwriting staff prices (mitigated: no reprice by default).

## Test plan

Permission (price:write), price/stock rules, rounding, DB constraint, no cost leak, responsive 320/768/1440 of the catalogue page.
