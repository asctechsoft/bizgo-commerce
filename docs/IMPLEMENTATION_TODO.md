# BizGo implementation checklist (check only after tests pass)

## Phase 0: architecture and approval
- [x] Read 2 original DOCX and source catalogue, inspect HTML demo — `docs/phase0/01_GAP_REPORT.md`
- [x] Create source gap report + all BLOCKED_DECISION tickets — `docs/phase0/02_BLOCKED_DECISIONS.md` (D01–D20), `docs/decisions/DECISION_LOG.md`
- [x] Write ADRs for stack, auth, money and inventory hold, API response, background jobs — `docs/decisions/ADR-0001…0014`
- [x] Draw ERD, migration strategy, permission matrix, status transitions — `docs/architecture/{ERD_AND_SCHEMA_PLAN,PERMISSION_MATRIX,STATE_MACHINES}.md`
- [ ] OpenAPI spec — **skeleton written** (`docs/api/openapi.skeleton.yaml`, 143 operations) but YAML/OpenAPI validity **not yet machine-checked** (no parser available offline; to be validated in P1-10)
- [x] Verify server-side B2B and factory DTO isolation by design — ADR-0008 (design only; enforcement tests in P1-08/P3-02)

## Phase 1: foundation, catalog, storefront
- [x] pnpm monorepo / Next.js storefront and backoffice / NestJS API and worker (`web/`, `backend/`, `packages/`; report: `docs/phase1/PHASE1_REPORT_VI.md`)
- [ ] Docker Compose Postgres/Redis/media-dev and `.env.example`; private networks — files written, `.env.example` done, **compose NOT RUN (Docker unavailable)**
- [x] Prisma migration, 8 categories and 82 DRAFT products imported from CSV
- [x] Auth/session/OTP security + resource-scoped RBAC + audit log (OTP delivery blocked on D15: fail-closed)
- [x] Public category/product/variant API, error/pagination, OpenAPI (variants arrive with Phase 2 SKU gate; products/categories done)
- [x] Rebuild HTML prototype header, hero, category, PDP and mobile menu with genuine API
- [ ] Accessibility, responsive QA and search; SEO for approved public pages — no horizontal overflow verified at 320–1024 px, search and sitemap done; **axe, 1280–1920 px, 200% zoom and Playwright NOT RUN**

## Phase 2: transaction-safe commerce (backend done; web screens NOT done — see docs/phase2/PHASE2_PROGRESS_VI.md)
- [x] SKU activation with verified pack/price/cost/stock/lot/region requirements (gate API; real products stay blocked: AI images + unverified origin)
- [x] Retail/wholesale price rules and quote calculation (retail only; wholesale tiers arrive in Phase 5)
- [ ] Authenticated/guest cart and merge; checkout quote with version+TTL — customer cart + quote done and tested; **guest cart/merge NOT built** (D16)
- [x] Atomic reservation with PostgreSQL and rollback; hold expiry worker — atomic reservation done; **expiry worker NOT built** (only needed for bank transfer, D06)
- [x] Idempotent order creation and immutable snapshots/events/outbox
- [ ] Customer order history and verified guest tracking — order history/detail/cancel done; **guest tracking NOT built** (D15/D16)
- [x] Admin order queue/confirm/cancel with audit (API; no admin screens yet)
- [x] E2E test last stock concurrency; price change; double-click (API-level on real PostgreSQL, 25 tests; browser E2E NOT RUN)
- [ ] Storefront screens: PDP add-to-cart, cart, checkout, success, account orders; admin screens for SKU/prices/inventory/orders — **NOT built**

## Phase 3: fulfillment and delivery
- [ ] Factory assigned queue and secure job detail DTO
- [ ] Stock confirm, FEFO lot pick, packing quantity/evidence, exception reason
- [ ] Partial/complete job and shipping manual tracking
- [ ] Stock dispatch ledger exactly once; cancel/release jobs
- [ ] Public tracking timeline and notifications via BullMQ
- [ ] E2E customer→admin→factory→carrier including shortage

## Phase 4: money, after-sales, release
- [ ] Verified bank transfer matching and secure COD tracking
- [ ] Settlement, supplier payable, expected vs actual margin
- [ ] Return/complaint with file evidence, review, refund and inventory correction
- [ ] Approved legal policy, seller contact, privacy/account deletion paths
- [ ] Admin reports, content, monitoring, audit, CI/CD, backups/restoration
- [ ] Staging security tests, accessibility, load/SEO, operational UAT and release gates

## Phase 5: B2B and automation
- [ ] Application review/role/tier/organization scopes
- [ ] MOQ/quote workflow, approval, quote expiration and conversion to order
- [ ] Reorder/partial deliveries and receivables if approved
- [ ] Approved payment and shipping provider adapters, signed webhooks/reconcile

## Phase 6: Flutter app
- [ ] OpenAPI-generated mobile client with consistent backend contract
- [ ] Native account/catalog/cart/checkout/orders/notifications
- [ ] Android/iOS QA, privacy/permissions, store release

## Universal acceptance
- [ ] No imaginary prices, packs, stock, seller, compliance or ship costs
- [ ] No admin/factory/customer cross-tenant resource leak
- [ ] Every mutation has validation; sensitive ones have idempotency/audit
- [ ] Happy and unhappy cases covered by tests; dev demo never masquerades as production

## Status addendum (2026-12-04) — read before trusting the phase lists above
The phase checklists above were written early and are partly stale (e.g. admin order/product screens and customer order screens now exist). Source of truth for what was built after Phase 2, with its limits, is the ADR list in `docs/decisions/DECISION_LOG.md`:
- ADR-0015 order fulfilment flow, support threads, SSE realtime (M003)
- ADR-0016 guide articles, site info, public inquiries (M004)
- ADR-0017 back-office product maintenance, media storage
- ADR-0018 back-office order list
- ADR-0019 staff accounts, forced password change, forgot/reset password (M005) — package `docs/dev-packages/DP-001-staff-accounts-password/`

Still blocked on owner decisions (nothing invented): D15 e-mail/SMS provider (password reset links, OTP delivery in production), D10/D11 object storage, D21–D23 contact/wholesale/lead handling.

From now on each change is tracked as a Development Package (`docs/process/DEV_WORKFLOW.md`); tick boxes here only when a package's `GATE_RESULT.md` is PASS and its `REVIEW.md` is human-approved.

## Status addendum (2026-12-18) — authentication rules
- D20 (MFA recovery) is decided: ADR-0027 (OWNER reset of staff, break-glass CLI) and ADR-0031 (self-service recovery with a 48-hour wait and e-mail warning). See the "Authentication and credential rules" paragraph in `docs/BIZGO_MASTER_IMPLEMENTATION_SPEC.md`.
- Built: staff accounts and forced password change (ADR-0019), SMTP delivery (ADR-0022), password reset needs the second factor (ADR-0028), 24-hour staff session (ADR-0029), password-strength meter on reset/change forms, six-box sign-in code step with auto-focus and recovery-code toggle, self-service MFA recovery (DP-014, `docs/dev-packages/DP-014-owner-mfa-self-recovery/`, IN_PROGRESS).
- Not built: regenerate recovery codes while signed in; second-OWNER approval or backup e-mail for recovery; strength meter on the storefront register form; SMS delivery (D15).

## Status addendum (2026-12-22) — guest cart
- Built (DP-015, `docs/dev-packages/DP-015-guest-cart-login-at-checkout/`, IN_PROGRESS): signed-out cart kept in the browser, priced by the API (`POST /v1/guest-cart/preview`), merged into the account cart after sign-in (`POST /v1/cart/merge`), sign-in only at checkout (ADR-0032).
- Not built: guest checkout, verified guest order tracking, cross-device guest cart.

## Status addendum (2026-12-22) — shipping fee by distance
- Built (DP-016, `docs/dev-packages/DP-016-auto-shipping-fee-by-distance/`, IN_PROGRESS): fee = base + per-km x km (road distance, straight-line fallback) from the owner's tariff; shown at checkout and on the order; staff only adjust by exception (ADR-0033).
- Waiting on the owner (part of D05): tariff figures (base fee, fee per km, max km, optional free-ship threshold) and a confirmed shop point. Until saved, customers see "Báo sau khi xác nhận". Choose `GEO_PROVIDER` (osm for dev, goong + `GOONG_API_KEY` for production).
- Not built: carrier API pricing, zone/weight/cold-chain surcharges.

## Status addendum (2026-12-28) — partner factory jobs (Phase 3, slice 1)
- Built (DP-017, `docs/dev-packages/DP-017-fulfillment-factory-jobs/`, IN_PROGRESS): factories tied to a warehouse, factory users, jobs per order (assign → accept/reject → stock-confirm → start packing → ready), staff SHIP completes the job and stays the only stock consumer, cancel/hold/fail cancel the job, factory DTO allowlist with key-scan test, factory portal and back-office panel (ADR-0034).
- Not built: lots and FEFO pick, partial jobs, packing photos (needs private storage D10/D11), restricted DB role and views, COD on the label (D13), SLA timers (D03), public tracking timeline and notifications (P3-06), shortage customer-choice flow beyond resume/withdraw.
- Shipping rule revised 2026-12-28: first 5 km free for orders from 1,000,000 VND only (ADR-0033 text updated; values are owner settings).
