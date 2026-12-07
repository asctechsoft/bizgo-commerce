# DP-003 Context — Google login/registration via Firebase

Stage 2 · Build Context.

## Files read before coding

- `backend/api/src/auth/{auth.controller,auth.service,auth.module,auth.dto,identity}.ts` — login/register/session creation
- `backend/api/test/helpers/app.ts` — test app, clock, provider access
- `web/storefront/src/components/AuthForms.tsx`, `src/lib/{api,errors}.ts`, `messages/vi.json`
- `packages/contracts/src/index.ts` (auth client), `packages/shared/src/errors.ts`
- `scripts/dev-stack.mjs`, `.env.example`, `.gitignore`
- Firebase docs: "Verify ID tokens" (claims to check, `securetoken@system.gserviceaccount.com` JWKS)

## Existing patterns reused

`SessionService.create`, `setCookies`/`loginBody`, `AuditService.record`, `OutboxService.enqueue`, `RateLimiter`, `AppError` codes → HTTP status map, `errorKey()` → `errors.codes.*`.

## Data and API surface touched

- Tables / columns: `external_identities` (new; unique `(provider, subject)`)
- Endpoints: `POST /v1/auth/firebase` (public, no CSRF like login, rate limited per IP)
- Permissions / roles: customer realm only; staff refused with 403
- Error codes: `EXTERNAL_AUTH_NOT_CONFIGURED` 503, `EXTERNAL_TOKEN_INVALID` 401, `CONSENT_REQUIRED` 409
- UI routes and message namespaces: `/dang-nhap`, `/dang-ky`; `auth.google.*`, `errors.codes.*`

## Invariants that must still hold afterwards

- A Firebase token alone never yields a staff/factory session; MFA rules unchanged.
- No secret or token is logged or stored; only the Firebase uid is kept.
- Account creation always records consent.
- Feature is off (503 / hidden button) when not configured.
