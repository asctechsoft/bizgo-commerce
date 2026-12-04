# BizGo development workflow (AI-assisted)

Every change that is more than a typo follows six stages and leaves a **Development Package** in `docs/dev-packages/DP-NNN-<slug>/`. The package is the maintenance record: someone who was not here can read it and know what was built, why, how it was checked and what is still open.

```
INPUT                                   STAGES                                         OUTPUT
Spec package  ─┐                        1 Plan & task decomposition                    Development Context  (CONTEXT.md)
Architecture  ─┤                        2 Build context                                Coding Plan          (PLAN.md)
Existing code ─┼──────────────────────► 3 Implement                  ─────────────►   Source code         (commits)
Data model/API─┤                        4 Test                                         Test results         (GATE_RESULT.md)
Business rules─┘                        5 Review                                       AI review summary    (REVIEW.md)
                                        6 Quality gate                                 ► Ready for QA
```

AI analyses, generates, suggests and evaluates. Humans review, validate, approve and decide. The AI never marks a package DONE and never approves its own review.

## Inputs (read in this order — same as `CLAUDE.md`)

| Input | Where |
| --- | --- |
| Spec package | `docs/BIZGO_MASTER_IMPLEMENTATION_SPEC.md`, `source/BizGo_01_*.docx` (BRD) |
| Architecture blueprint | `source/BizGo_02_*.docx`, `docs/architecture/`, `docs/decisions/ADR-*.md` |
| Existing source and modules | `backend/api/src/<module>`, `web/*`, `packages/*` |
| Data model and APIs | `prisma/schema.prisma`, `docs/api/openapi.json`, `docs/ui_route_api_matrix.csv` |
| Business rules and constraints | `CLAUDE.md`, `docs/decisions/DECISION_LOG.md` (D01–D23 are owner decisions, `BLOCKED_DECISION` = not decided) |

## Stages

### 1 · Plan & task decomposition  → `PLAN.md`
- Open the package: `pnpm dp:new <kebab-slug> "<Title>"` (creates the next `DP-NNN` from `_templates/`).
- Write goal, scope / out of scope, the business rules that apply (quote the source), vertical slices each with an observable "done when", risks, test plan.
- **Human gate:** the owner or tech lead approves `PLAN.md` (name + date at the top) before code starts. A plan that needs an undecided real-world fact (price, carrier fee, legal text, provider) lists it as `BLOCKED_DECISION` and the affected part is not built; other safe work continues.

### 2 · Build context  → `CONTEXT.md`
- List the files actually read, the existing pattern being reused, tables / endpoints / permissions / error codes / UI routes touched, and the invariants that must still hold afterwards (e.g. factory DTOs carry no money; backend decides totals and state).
- Architectural change → write the ADR now (`docs/decisions/`, index row in `DECISION_LOG.md`).

### 3 · Implement
- One slice = one small commit: schema + **new** migration (never edit an applied one) + service/controller + shared error codes + contracts client + OpenAPI snapshot (`pnpm --filter @bizgo/api openapi:export`) + UI + `messages/vi.json` + tests.
- Backend owns price, stock, state, payment, permissions. Client checks are convenience only. Sensitive writes: audited without secrets, step-up MFA where required, idempotent where retried.
- Customer/Admin UI text is Vietnamese (in `messages/*.json`); code, specs, ADRs, commits are English. Nothing is shown as working if it is mocked or a placeholder; invented SKU/price/stock/contact data is forbidden.
- Prisma client regenerates only with the dev stack stopped (Windows locks the engine DLL).

### 4 · Test
- Unit + integration tests ship in the same commit as the behaviour. Required coverage by risk: permissions (allowed **and** denied, per role), state transitions, concurrency / idempotency / webhook replay, audit rows, price & stock rules, responsive 320–1920 for UI.
- Integration tests run against a cloned PostgreSQL via `createTestApp()` (see `backend/api/test/helpers/`).
- Visual changes: check 320, 768, 1440 px in the browser and say plainly what could **not** be checked (e.g. a screen behind a login you could not pass).

### 5 · Review  → `REVIEW.md`
- Review the commit range against the checklist in `_templates/REVIEW.md`. Each finding gets a resolution (fixed in hash / accepted because / deferred to). Use `/code-review` or `/security-review` for an independent pass.
- Tick a box only if it was verified, not assumed.

### 6 · Quality gate  → `GATE_RESULT.md`
- `pnpm gate -- --dp DP-NNN-<slug>` runs lint, format, typecheck, all tests, OpenAPI drift (and `--build` also builds both web apps) and writes a generated `GATE_RESULT.md`. It mirrors `.github/workflows` so green here means green in CI. Never hand-edit the result file.
- **Human gate:** a person reads REVIEW.md + GATE_RESULT.md, records APPROVED / CHANGES REQUESTED in REVIEW.md, and only then the package is Ready for QA.

## Package status

`PLANNED → IN_PROGRESS → IN_REVIEW → READY_FOR_QA → DONE` (or `BLOCKED`). QA and release (staging deploy, smoke test, owner sign-off) are outside the package and tracked in `docs/IMPLEMENTATION_TODO.md`.

## Command cheat-sheet

| Need | Command |
| --- | --- |
| Open a package | `pnpm dp:new <slug> "<Title>"` |
| Fast check while coding | `pnpm lint`, `pnpm typecheck`, `pnpm test` |
| Full gate | `pnpm gate` |
| Gate + production web builds | `pnpm gate -- --build` |
| Gate and record in package | `pnpm gate -- --dp DP-001-staff-accounts` |
| Regenerate API snapshot | `pnpm --filter @bizgo/api openapi:export` |
| Build + run local stack | `pnpm stack:build` then `pnpm stack:start` |

## When something is blocked

Do not guess. Put the question in `DECISION_LOG.md` as `BLOCKED_DECISION D<n>`, note it in the package's *Open risks*, build only what does not depend on it, and report it to the owner.
