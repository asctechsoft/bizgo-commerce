# DP-017 Plan — Factory jobs: assign, accept, pack, hand over

Stage 1 · Plan & Task Decomposition. Approved by: pending human approval (the owner asked to continue with Phase 3 on 2026-12-28; the plan itself is not yet reviewed)

## Goal

Back-office staff can assign a confirmed order to a partner factory. The factory's own users see only their jobs, accept or reject them, confirm stock, pack, and mark them ready. Staff then ship the order with carrier and tracking exactly as today. The factory never sees prices, costs, margins, discounts, payments or customer e-mail.

## Scope

In scope (slice 1, Phase 3 items P3-01, P3-02, P3-03 minus lots, P3-05, part of P3-08):

- Tables `factories`, `factory_assignments`, `fulfillment_jobs`, `fulfillment_job_events` (migration M013).
- Admin API: create/update factories, assign users to a factory, assign an order to a factory, resume a BLOCKED job, withdraw a job.
- Factory API `/v1/factory/jobs`: list, detail, accept, reject, stock-confirm, block, start packing, mark ready. Explicit DTO allowlist, factory scope on every query.
- Order sync: job start/ready move the order PACKING/READY_TO_SHIP; staff SHIP completes the job in the same transaction as the existing dispatch; cancel/hold/fail cancel the active job.
- Screens: factory portal (queue + job detail), admin factory management, assign panel on the admin order page.
- ADR-0034, OpenAPI, contracts, i18n, tests.

Out of scope (and why):

- Lots, FEFO pick, expiry checks: there is no lot table and no real lot data; inventing it is forbidden. Slice 2.
- Partial jobs and split shipments: later slice.
- Packing photos and evidence: needs private object storage (D10/D11). The existing media store is public, so it must not be reused for photos that can show customer data.
- Restricted PostgreSQL role and views (ADR-0008 layer 3): explicitly deferred; layers 1 and 2 (DTO allowlist, scope predicate) plus the key-scan test are built now.
- COD amount on the factory label: D13 undecided, so no money field.
- SLA timers: D03 undecided; `sla_due_at` exists and stays null.
- Seeding any real factory: factories are created by the owner.

## Business rules and constraints that apply

- CLAUDE.md: "Factory DTOs must never reveal retail pricing, cost, margin, discounts, payments/settlements. Enforce server-side resource scoping."
- ADR-0008 (DTO per role, scope, 404 for other factories' ids), ADR-0015 (staff SHIP is the one place stock is consumed), ADR-0005 (order transition table is the only authority), STATE_MACHINES.md "Fulfillment (factory job)".
- Permission matrix: `order:assign-factory` for SALES_CS and OWNER; accept/reject by FACTORY_MANAGER only; FACTORY_STAFF may pack.

## Slices

Each slice ships on its own: code + migration + tests + OpenAPI/contracts/i18n, small commit.

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Schema, shared status table, services, admin and factory API, order sync | Tests pass: isolation key scan, cross-factory 404, one DISPATCH, cancel races | `prisma`, `packages/shared`, `packages/contracts`, `backend/api/src/fulfillment`, `orders.service.ts` |
| 2 | Screens | Factory user works a job in the browser; staff assigns an order; 320–1920 check | `web/backoffice` |

## Risks and unknowns

- Money-sensitive: stock is consumed only by staff SHIP. The factory side never touches stock, so there is no second DISPATCH path.
- Race: cancel vs accept, double accept, reassign after reject. All job actions lock the order row first (`FOR UPDATE`), then the job row, and update with a status guard.
- Data leak: a coding mistake could add a forbidden key. Mitigated by mapper allowlists and the recursive key-scan test.
- BLOCKED_DECISION D03 (real factory and warehouse structure) and D13 (COD on label) do not block this slice.

## Test plan

Permission (factory token on admin routes, customer on factory routes, staff on factory routes), scope (factory A on factory B's job is 404), DTO key scan with non-zero price/cost fixtures, state transition (every edge, illegal edges 409), concurrency (double accept, cancel vs accept), exactly one DISPATCH ledger entry, audit rows, reject then reassign, hold/fail/cancel cancel the job. Responsive 320–1920 on the portal.
