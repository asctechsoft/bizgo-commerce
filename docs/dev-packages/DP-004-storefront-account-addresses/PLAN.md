# DP-004 Plan — Storefront account overview and address book

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat, 2026-12-07 (screens supplied as images).

## Goal

A signed-in customer sees an overview with what matters (processing/delivered orders, saved addresses, cart, recent orders, default address, recently bought products) and manages several delivery addresses on their own account: pick the place on a map, choose Vietnamese province/district/ward, mark one as default, edit or delete.

## Scope

In scope:

- Redesign of `/tai-khoan` per the supplied target image.
- Address page: map (left) + form (right) + saved address cards with choose-default / edit / delete.
- Address fields: label, building, delivery note, call permission, map pin; per-customer scoping (already server-side).
- Vietnamese divisions selectors from a static dataset.
- Migration M008, API validation, OpenAPI/contracts, tests.

Out of scope (and why):

- Places autocomplete, distance/shipping fee from the pin: no carrier fee is defined (CLAUDE.md: never invent shipping fees).
- Reorder buttons / prices in "recent products": would imply live price/stock; the section links to the order instead.
- Updating the dataset to the 2025 reform: owner/ops decision.

## Business rules and constraints that apply

- Backend owns delivery feasibility; the pin and the form are inputs only (CLAUDE.md).
- No invented commercial data (no prices or stock in the overview history).
- Order snapshots copy the address at order time.

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Address details backend | 9 integration tests pass; invalid pin → 400; default rules hold | prisma, me module, contracts, orders snapshot |
| 2 | Overview redesign | `/tai-khoan` matches target at 320/768/1440 | AccountOverview, messages |
| 3 | Address book UI | add/edit/default/delete work through the API; selectors cascade | AddressesView/Form/MapPicker, vn-divisions |
| 4 | Map integration | works once Goong keys are configured | goong lib, picker, env |

## Risks and unknowns

- Goong keys, prepaid balance and terms are the owner's. Dataset vs reform (ADR-0023).

## Test plan

- Permission/scoping: another customer's address is NOT_FOUND. Default/promotion rules. Pin bounds. Unit tests for name matching/geocode parsing. Responsive 320/768/1440 browser check.
