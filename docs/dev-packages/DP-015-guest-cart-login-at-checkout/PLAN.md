# DP-015 Plan — Guest cart, sign-in only at checkout

Stage 1 · Plan & Task Decomposition. Approved by: <!-- name + date before implementation starts -->

## Goal

A signed-out visitor can add to the cart, change quantities and remove lines without logging in. The cart survives reloads in the same browser. Sign-in is asked only when they press checkout; after signing in the browser cart is folded into the account cart and they continue to checkout. Signed-in customers keep managing their orders (status groups, detail, cancel, reorder) as before.

## Scope

In scope:

- ADR-0032; `POST /v1/guest-cart/preview` (public, stateless, rate limited) and `POST /v1/cart/merge` (customer, idempotent); contracts client methods.
- Storefront: browser guest cart (`lib/guest-cart.ts`), one cart API for the UI (`lib/cart-store.ts`), add buttons (catalogue and PDP), header count, cart page, checkout redirect to login, merge after sign-in (password and Google).
- Tests: backend integration, storefront unit tests for the storage rules.

Out of scope (and why):

- Guest checkout and verified guest order tracking: needs an owner policy decision (spec "if policy enabled").
- Cross-device guest carts: would need a server anonymous cart and a cookie token.
- New order-management screens: the customer order list/detail/cancel/reorder already exist; only verified, not rebuilt.

## Business rules and constraints that apply

- Owner request 2026-12-22: no login to add to cart, login only at payment; cart kept locally and merged on login; customers manage their orders.
- CLAUDE.md: the backend owns price, stock, state; the client never forces totals; idempotency for state-changing writes; tests mandatory; no demo localStorage auth.
- ADR-0010 (checkout re-prices), ADR-0006 (idempotency), spec section 8 (guest cart, merge on login).

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | API: preview + merge | signed-out preview prices lines and flags missing; merge adds, skips DRAFT, is idempotent and scoped to the caller | backend/api commerce, contracts, openapi |
| 2 | Storefront guest cart | add as guest works from list and PDP; reload keeps the cart; header count and cart page work signed out | web/storefront |
| 3 | Sign-in at checkout | cart button goes to login; after sign-in the cart is merged and checkout opens | web/storefront |

## Risks and unknowns

- Two tabs signing in at once: shared merge idempotency key; replay returns the stored result.
- Stale `localStorage` ids (variant removed): preview reports them missing and the client drops them.
- Public preview endpoint could be hammered: rate limit per IP; no writes.
- Price shown to a guest is informational; checkout can answer `PRICE_CHANGED`.

## Test plan

Backend: public preview without session/CSRF, duplicate lines merged, DRAFT and unknown variants reported missing, bad input 400, no price accepted from the client; merge requires a session and an Idempotency-Key, adds to existing quantities, skips unsellable lines, replay does not double, other customers untouched. Storefront unit: stored shape holds only id and quantity, tampered storage ignored, caps, merge snapshot subtraction, merge key reuse. Manual/browser: guest add, reload, sign in, merge, checkout.
