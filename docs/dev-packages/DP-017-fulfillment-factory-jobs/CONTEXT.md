# DP-017 Context — Factory jobs: assign, accept, pack, hand over

Stage 2 · Build Context. Written after PLAN.md is approved; keep it short and exact.

## Files read before coding

- `docs/architecture/STATE_MACHINES.md` (fulfilment and order tables), `docs/architecture/PERMISSION_MATRIX.md`: states and who may act.
- `docs/decisions/ADR-0008-dto-per-role-and-factory-isolation.md`: factory DTO allowlist and scope rules.
- `docs/decisions/DECISION_LOG.md` ADR-0015: staff SHIP consumes stock (why the factory must not).
- `packages/shared/src/order-transitions.ts`, `backend/api/src/commerce/orders.service.ts` (`transition`, cancel paths), `inventory.service.ts` (consume/release).
- `backend/api/src/auth/*` (realm FACTORY guard), `packages/shared/src/permissions.ts` (factory roles and forbidden permissions).
- `backend/api/test/integration/{commerce,fulfilment,rbac-mfa}.test.ts` and helpers: fixtures, login by realm, generated permission matrix test.

## Existing patterns reused

- Idempotency (`IdempotencyService.execute`), audit and outbox written in the same transaction as the state change, `Paginated` envelope, `AppError` codes, DTO classes with class-validator, the carriers page layout for the back-office screen, `useLive`-free polling for the portal.

## Data and API surface touched

- Tables / columns: `factories`, `factory_assignments`, `fulfillment_jobs`, `fulfillment_job_events` (append-only trigger), partial unique index one active job per order (M013).
- Endpoints: see README.
- Permissions / roles: `order:assign-factory` (assign, resume, withdraw, list factories), `order:read:all` (job reads), `settings:write` (create/update factory), `user:manage` + fresh MFA (assign users), `fulfillment:read:asg` / `fulfillment:act` (factory); accept/reject need role FACTORY_MANAGER.
- Error codes: NOT_FOUND (other factory or unassigned account), FORBIDDEN (staff role on accept/reject), INVALID_STATE_TRANSITION, INSUFFICIENT_STOCK, VALIDATION_ERROR.
- UI routes and message namespaces: `/factory`, `/factory/jobs/[id]`, `/admin/factories`, order page panel; namespaces `factory`, `jobs`, `fulfillment`, `factories`, toast keys.

## Invariants that must still hold afterwards

- Factory responses never carry price, discount, total, payment, cost, margin or customer e-mail (key-scan test).
- Stock is consumed only by staff SHIP, exactly once (one DISPATCH row); cancel releases it once.
- At most one active job per order; the order status table stays the only authority for order changes.
- A factory user reaches only their own factory's jobs; anything else is 404.
