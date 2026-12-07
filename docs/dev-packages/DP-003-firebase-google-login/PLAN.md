# DP-003 Plan — Google login/registration via Firebase

Stage 1 · Plan & Task Decomposition. Approved by: owner request in chat 2026-12-07 (scope below is the AI's reading of it; human sign-off on this plan is still pending)

## Goal

A customer can sign in or create an account with one click on "Tiếp tục với Google" on the login and register pages, without waiting for an e-mail/SMS code. The API verifies the Firebase ID token itself and issues BizGo's own session.

## Scope

In scope:

- `POST /v1/auth/firebase` (server-side ID-token verification, account lookup/link/create, consent, audit, session).
- Migration M007 `external_identities`; shared error codes; contracts client; OpenAPI snapshot.
- Storefront Google button on `/dang-nhap` and `/dang-ky`, consent step for first-time users, Vietnamese messages.
- Dev hint on the OTP step explaining that dev codes are printed in the API log.
- ADR-0021, env template, dev-stack picks up the Firebase project id.

Out of scope (and why):

- Firestore: the owner enabled it but did not say what it should store; identity/business data stay in PostgreSQL (ADR-0021). Asked in the report.
- Real e-mail/SMS delivery: BLOCKED_DECISION D15.
- Google login for staff/factory: they keep password + MFA (security; MFA recovery D20 still blocked).
- Other providers (Facebook, Apple, phone/SMS via Firebase): not requested.

## Business rules and constraints that apply

- CLAUDE.md: backend owns authn/authz and state; frontend never trusts itself. "Remove localStorage demo auth, fixed OTP…" — nothing demo is added.
- ADR-0002 realms/roles/session model; MFA mandatory for OWNER/ACCOUNTANT (must not be bypassable through Google).
- Consent is recorded (`UserConsent`, version `draft-1`, real policy text pending D09).

## Slices

| # | Slice | Done when (observable) | Touches |
| --- | --- | --- | --- |
| 1 | Schema + config + error codes | migration applies; `FIREBASE_PROJECT_ID` optional | prisma, shared, env.ts |
| 2 | Token verifier + AuthService + endpoint + tests | 23 integration tests pass (bad sig/aud/iss/alg/expiry, staff refused, link, takeover, consent, 503) | backend/api/src/auth, test/integration |
| 3 | Storefront button + i18n + env | button visible when configured, hidden otherwise; typecheck/lint clean | web/storefront, contracts |
| 4 | ADR, DP, gate, browser check | `pnpm gate` PASS; layout checked 320/768/1440 | docs |

## Risks and unknowns

- A real Google popup login cannot be exercised by the AI (needs the owner's Google account in a browser); only the server side is proven with test-signed tokens. Real-key verification path (`GoogleKeySource`: JWKS fetch/cache) has no automated test against Google.
- Firebase console must have Google provider enabled and `localhost` authorised; otherwise `auth/operation-not-allowed` / `auth/unauthorized-domain` (handled with messages).
- Users created via Google have no password.

## Test plan

Permission (staff refused), audit rows written, token verification matrix, consent, account takeover, suspended, fail-closed 503, responsive 320/768/1440 of the auth pages.
