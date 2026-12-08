# DP-009 Plan — Accounts & roles screen, role-aware back office

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat (new "Tài khoản & Phân quyền" UI mock-ups + "make create-account / permissions work for each person's role"), 2026-12-08.

## Goal

The owner opens "Tài khoản & Phân quyền" and sees counters, a filterable table of staff accounts with role chips, status and per-row actions, the roles with how many people hold each, the permissions each role really has (grouped, read-only), and an activity log. Adding an account opens the new two-column dialog. A person who signs in then sees only the menu entries and dashboard data their role may use.

## Scope

In scope:

- Backend: the session summary (`GET /v1/auth/session`) also lists the caller's permissions (from the database, the runtime source of truth); the audit endpoint can be filtered by `entityType`.
- Back-office: new accounts screen (KPI cards, table + filters + paging + row menu, roles panel, permissions by group, activity tab), new create dialog with the supplied illustration, menu entries filtered by permission, dashboard calls skipped for permissions the role lacks, login URL in the one-time-password dialog follows the role's realm (admin vs factory).

Out of scope (and why):

- Create / edit / delete **roles** and editing a role's permissions ("Thêm vai trò", "Chỉnh sửa vai trò", "Xóa vai trò"): the eight roles and their meaning are fixed by the architecture (RoleCode enum, MFA and realm rules, factory forbidden permissions guard). Runtime-editable RBAC is a security decision for the owner: BLOCKED_DECISION, nothing built, buttons not shown.
- Fields with no data model: username (sign-in is by e-mail), phone, notes, branch/warehouse data scope, "Đã vô hiệu hóa" status (statuses are active / suspended / pending). The "Đã vô hiệu hóa" card becomes "Chờ đổi mật khẩu" (real: accounts still on a temporary password).
- Admin-chosen password + confirmation in the create dialog: ADR-0019 gives the new person a one-time temporary password they must change; an admin who knows a user's password is a regression. The dialog explains this instead.
- Bulk actions (checkbox column), global search box and notification bell in the top bar.
- Month-over-month deltas on the status cards (no status history); only "created in the last 30 days" is shown, computed from `createdAt`.

## Business rules and constraints that apply

- Backend decides access; hiding a menu entry is convenience only and every call is still refused with 403 without the permission.
- Role changes and locks already sign the person out and are audited (DP-001); unchanged.
- Permissions shown come from `GET /v1/admin/roles` (database), not from a copy in the browser.

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Backend | tests: session lists the role's permissions, changes after a role change, audit filter works and stays permissioned | auth service/controller, admin controller, contracts, OpenAPI |
| 2 | Role-aware shell | menu and dashboard show only what the role can use | AdminShell, dashboard page |
| 3 | Accounts screen + dialog | new UI renders with real data, create / edit / lock / reset still work | accounts page + components, messages, asset |

## Risks and unknowns

- A role such as WAREHOUSE has almost no screen in the admin menu yet (inventory screen is a placeholder): it lands on a dashboard with little on it. Honest, but worth a follow-up.
- Permission labels are written in Vietnamese in `vi.json`; a unit test fails if a permission is added without a group or label.

## Test plan

Integration: session permissions per role, effect of a role change, 403 for a menu-hidden endpoint, audit filter + permission. Unit: permission grouping covers every permission, KPI counters, filters, paging.
