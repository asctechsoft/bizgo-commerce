# DP-012 Plan — Admin settings hub and store profile

Stage 1 · Plan & Task Decomposition. Approved by: <!-- name + date before implementation starts: NOT YET APPROVED, work started on the owner's request in chat 2026-12-08 -->

## Goal

Opening **Cài đặt** in the back office shows a settings screen (left list of groups, right panel) instead of the "Sắp có" placeholder. The OWNER can enter the shop's public details (name, short name, description, phone, e-mail, address, website) and choose the back-office look (light, dark, system). Groups whose screen already exists open that screen; groups that are not built say "Sắp có".

## Scope

In scope:

- `GET/PUT /v1/admin/settings/store` (permission `settings:write`, OWNER only), stored as `store.*` rows in the existing `settings` table, audited by field name.
- Settings screen `/admin/settings` (`?tab=store|appearance`), message namespace `settings`.
- Shared `useTheme` hook (avatar menu and settings stay in sync).
- Left-list entries: shipping, payments, accounts, security open their own screens.

Out of scope (and why):

- Logo upload and brand colour: no asset pipeline for shop-level images, and a stored colour would not change the theme, so it would be a fake control.
- System options, notifications, backup/restore, about: no backend behind them. Listed as "Sắp có", not as forms.
- Showing the profile on the storefront or in e-mails: the legal "registered seller" text is still a BLOCKED_DECISION; wiring contact data into public pages needs the owner's answer first.

## Business rules and constraints that apply

- CLAUDE.md: "no invented … actual registered seller or shipping/carrier fee" → every field except the brand name starts empty; the mock's sample phone/address/e-mail are **not** used.
- CLAUDE.md: "Never silently claim a feature working if … a screen is merely a placeholder" → unbuilt groups are marked, the profile page says plainly it is not shown on the storefront yet.
- RBAC: `settings:write` is held by OWNER only (packages/shared/src/permissions.ts).
- Audit: writes record the changed field names, never phone/e-mail/address values (ADR-0007 redaction spirit).

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Store profile API | OWNER reads/saves; others get 401/403; bad input 400; audit row has field names only | `admin/store-profile.*`, `admin.controller.ts`, `app.module.ts`, contracts, OpenAPI |
| 2 | Settings screen | `/admin/settings` shows the list, the profile form saves, appearance switches the theme | `app/admin/settings`, `use-theme`, `NavIcons`, `vi.json` |

## Risks and unknowns

- Owner e-mail/phone/address are personal data: kept out of the audit log.
- The profile is not consumed anywhere yet; if the owner expects it on the storefront, that is a follow-up needing the legal-text decision.

## Test plan

- Permission: OWNER allowed; SALES_CS, ACCOUNTANT, WAREHOUSE and visitors refused (integration).
- Validation: bad name/e-mail/phone/website/long text → 400, nothing stored (integration).
- Audit: field names only; no row when nothing changed (integration).
- UI: typecheck, eslint, unit tests; responsive 320–1920 and the screen itself behind the OWNER login **not checked in a browser by the AI**.
