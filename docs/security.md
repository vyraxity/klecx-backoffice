# Klecx Backoffice — security checklist (Step 7.1)

Checked on **2026-12-18** against `dev` after Wave 7 (Steps 1.1–6.5), with Klecx `dev` at the same date. Klecx's side of the same review is the "Admin API (Backoffice Step 7.1)" section of Klecx's `docs/security-review.md`.

**Re-check** before going live (Step 7.3), and whenever a step adds a screen, a server action, a Klecx admin route or a new kind of token claim.

Status: **Pass** (in place and tested), **Gap** (open; who and when), **Check** (to verify after another step).

## Open items

| # | Item | Who / when |
|---|---|---|
| G1 | **External review** of the token bridge and the credit/billing actions by someone who didn't write them (the same reviewer as Klecx's G2 if possible). Brief: `docs/external-review-brief.md`. | Owner, before Step 7.3 |
| G2 | **Production keys** (Step 7.3): a new Ed25519 pair for production, never the preview one; Klecx production `BACKOFFICE_AUDIENCE=klecx-production`; separate `BETTER_AUTH_SECRET`, `CRON_SECRET`, database and Upstash per environment. Steps: `docs/runbook.md` §1. | Owner, Step 7.3 |
| G3 | **Klecx metrics read raw rows.** `GET /api/v1/admin/metrics` (the Metrics page) loads every AI call of the range. Over a seeded year at ~300 calls a day, the 92-day range answers in ~0.5 s (under the 1 s target, after this step summed the ledger in the database). It grows with traffic: at roughly twice that volume, move it to Step 3.2's daily rollups. | Later, when traffic grows |
| G4 | **Old secrets in Klecx's git history** (Klecx's G4, from Step 8.3): a full-history Gitleaks scan of Klecx finds only those 6 (quickbot-era RapidAPI key, two old `.env.example` values and their copy). The backoffice's history is clean. | Owner, before applying to Creem |

## A2 — the token bridge

| Check | Status | Evidence |
|---|---|---|
| Ed25519 (EdDSA) only; private key only in the backoffice, public keys only in Klecx (a private `d` in `BACKOFFICE_PUBLIC_KEYS` stops Klecx) | Pass | `server/klecx/token.ts`, `server/klecx/config.ts` (the signing key is checked without echoing it); Klecx `server/env.ts`, `server/http/admin-token.ts` |
| Expiry: ≤ 60 s lifetime, ±30 s skew, `iat` not in the future | Pass | Klecx `step-bo-2-1-admin-api-auth` (expired, too-long lifetime) |
| Replay: `jti` single-use for 120 s (longer than lifetime + skew); Upstash in deployed environments, **fails closed** if it can't be reached | Pass | same test (replayed `jti`) |
| Audience: `klecx-local` / `klecx-preview` / `klecx-production`; the client refuses an audience that doesn't match `APP_ENV` | Pass | same test (other audience); `step-1-1-env`, `step-2-2-klecx-client` |
| Path binding: `htm`, `htu` (path + query exactly) and `bh` (body hash, required for every write, `""` hashed when empty) | Pass | same test (other method, path, body) |
| Unknown `kid`, other issuer, bad signature → 401 `admin_token_invalid`; the cause only in Klecx's logs (never the token) | Pass | same test; Klecx `fail()` logs the failure kind only |
| `perms` = the admin's permissions **at signing time** (read from the database on every request), so removing a role takes effect at once | Pass | `actorFromSession()` → `getAdminAccess()` per request |
| Special claims are signed only where they apply: `ipSubject` + `approvalId` only for the sign-in IPs and dispute-evidence routes with an approved, unexpired reveal for that person by this admin; `credits` only for the adjust route | Pass | `checkIpReveal()` in `server/klecx/client.ts`; `step-4-1-people`, `step-5-4-dispute-evidence`, `step-5-2-credits` |
| Admin routes accept only the token: Klecx's cookie admin path (a Klecx `User.role = ADMIN` session, outside production) is gone since Step 7.2 (`vyraxity/klecx#59`, merged 2026-12-18); a request without a token is 401 in every environment, the session is never read, and the audit guard (A5) applies to every admin write | Pass | Re-checked on Klecx `dev` at 9c5d99a (2026-12-18): `resolveAdmin()` in `server/http/route.ts` calls only `verifyAdminToken()`; no `devCookieAdmin` left; Klecx `step-bo-2-1-admin-api-auth` ("Backoffice Step 7.2 — no cookie path") and `step-bo-7-1-admin-audit` pass |
| Permission checked twice: the backoffice refuses (audited) before sending; Klecx refuses again (403) | Pass | `step-2-2-klecx-client`; Klecx `step-bo-2-1-admin-api-auth` (every route without its permission → 403) |
| Only listed routes can be called (`KLECX_ROUTES`), and the list matches Klecx's (contract test, also against preview's live `meta` in CI) | Pass | `klecx-contract.test.ts`, the `klecx-contract` CI job |
| Writes carry an idempotency key; credit adjustments, extensions, blocked domains, job runs and cache deletes answer a retry with the first result | Pass | per-step tests in both apps |
| The system token (daily erased-notes job) is GET-only, `sub: "system"`, its own permissions | Pass | `klecxForSystem()`; `step-4-4-deletions-exports` |
| Accepted risk: the token carries **all** the admin's permissions, not only the route's (Klecx reads `users.pii` to decide which fields to send, `users.ip.request` for evidence). A stolen token is bound to one request for 60 s, so this widens nothing in practice. | Pass (noted) | — |

## A3 — staff accounts, roles, four eyes

| Check | Status | Evidence |
|---|---|---|
| Invite-only, no sign-up, no Better Auth HTTP route (every step is a server action) | Pass | `step-1-2-sign-in-flow`, `step-1-2-invitations` |
| Password + mandatory TOTP; a remembered device skips only the code, 7 days from when it was typed, never the password; never step-up | Pass | `fix-remember-device` |
| Sessions: 30 min idle, 8 h hard limit; disabled or off-domain admins lose every session | Pass | `step-1-2-session-rules` |
| Cookies: prefix `klecx-backoffice`, httpOnly, SameSite=Lax, `Secure` outside local | Pass | `server/auth/auth.ts` (`useSecureCookies`), `server/auth/device-trust.ts` |
| Brute force: sign-in 20 per IP and 5 per email per 10 min; step-up 5 per 10 min per admin; invitations per IP and per person; email alert on every full sign-in | Pass | `server/rate-limit.ts`; `step-1-2-sign-in-flow`, `step-1-3-audit-step-up` |
| **Step-up on every action A3 lists**: erase now, change an email (and every `users.security` action: reset two-factor, end sessions, remove a sign-in method, send a set-password link), approve a four-eyes request, pause `ai` / `signups` (and turn on image generation), a job that erases data, managing admins and roles, ownership transfer. Without a fresh code each answers `step_up_required` and sends or changes nothing. | Pass | **new:** `step-7-1-step-up` (18 actions, as the Owner without a code) |
| One Owner (app lock + database trigger); nobody acts on the Owner or on themselves; nobody gives or removes a role above their own | Pass | `step-1-3-admin-management`, `step-1-3-ownership-approvals` |
| Four eyes: credit adjustments above the role's limit (always above 5,000) and IP reveals; never one's own request; approved adjustment runs once within 24 h; Klecx re-checks the limits and the approved delta from the signed claim | Pass | `step-1-3-ownership-approvals`, `step-5-2-credits`; Klecx `step-bo-5-2-admin-credits` |
| Every screen, API route and server action checks its permission | Pass | `step-1-3-route-permissions` (every page and API route listed; every server action through `runAdminAction()`) |

## A4 — privacy

| Check | Status | Evidence |
|---|---|---|
| Klecx answers only allow-listed DTOs; a forbidden-key test covers every admin route (static schemas + every GET at runtime over seeded data) | Pass | Klecx `step-bo-2-1-admin-dto-privacy` |
| Personal details only with `users.pii`; masked email otherwise | Pass | Klecx `step-bo-4-1-user-lookup` and later steps |
| IP addresses only after an approved reveal, audited in both apps | Pass | `step-4-1-people`; Klecx `step-bo-4-1-user-lookup` |
| No copies of Klecx data here; notes erased with the account (daily job and Erase now) | Pass | `step-4-4-deletions-exports` |
| Nothing persisted in the browser (no `localStorage` / `sessionStorage`; theme is a cookie) | Pass | grep on 2026-12-18 |
| Audit metadata keeps only ids, numbers and booleans | Pass | `sanitizeAuditMetadata()`; `step-1-3-audit-step-up` |

## A7 rule 5 — every write is audited

| Check | Status | Evidence |
|---|---|---|
| **Backoffice:** after a console action succeeds, `runAdminAction()` checks that a row of this admin with this request's id exists in `admin_audit_log`. In tests a missing row fails the action; elsewhere it is logged as `admin_action_not_audited`. | Pass | **new:** `server/authz/actions.ts` (`checkActionAudited()`); `step-7-1-audit-completeness` runs **every exported console server action** (47, every variant of the multi-action ones) once against the fake Klecx and fails when an action has no scenario |
| **Klecx:** after an admin write through a token succeeds, `route()` checks for an `audit_logs` row of that admin with the token's `rid` (or, for a retried write, its idempotency key). In tests a missing row fails the request; elsewhere it is logged and sent to Sentry. A write that changed nothing calls `markAdminWriteUnchanged()`. | Pass | **new:** Klecx `server/admin/audit-check.ts`, `step-bo-7-1-admin-audit`; `npm run check:admin-audit` (and CI) fails when a write route in `ADMIN_ROUTES` was never called successfully by a test: 37 of 37 |
| The request id is made by the server | Pass | **fixed:** `proxy.ts` used to keep an `x-request-id` sent by the browser, which then went into both audit logs; it now always sets a fresh one (`step-7-1-request-id`) |
| Rows can't be changed or deleted (trigger) | Pass | `step-1-3-audit-step-up` |
| Refusals are audited (`result = refused`), and Klecx's 4xx answers on writes | Pass | `authorize()`; the Klecx client |

## Headers, CSP, logs, dependencies, secrets

| Check | Status | Evidence |
|---|---|---|
| Security headers on every path; nonce CSP with `strict-dynamic`, no `unsafe-inline` scripts, `frame-ancestors 'none'`; API answers `default-src 'none'` and `no-store`; `noindex` | Pass | `step-1-1-security-headers` |
| Rate limits on Klecx admin calls: 300 a minute per admin; account recovery 10 an hour per person | Pass | Klecx `server/http/rate-limit.ts` |
| Cron routes: `CRON_SECRET`, compared in constant time; none configured = every call refused | Pass | `server/cron.ts`; `step-1-3-route-permissions` |
| Logs: JSON, keys that carry secrets or content redacted, emails masked; no `console.*` in server code | Pass | `step-1-1-log` |
| Dependency audit (production dependencies, high and critical) | Pass | `npm run check:audit` in both apps on 2026-12-18: none |
| Gitleaks: CI on each branch; full history on 2026-12-18 | Pass (G4) | backoffice: no leaks; Klecx: only G4's 6 (made-up test values found again on other commits were added to Klecx's `.gitleaksignore`) |

## Load

| Check | Status | Evidence |
|---|---|---|
| Cost and metrics pages with a year of data stay under 1 s | Pass (G3) | Klecx: cost routes < 300 ms over a seeded year (`step-bo-3-2-cost-rollups-api`); metrics over a seeded year (~110,000 calls): 92 days ~0.5 s, a week ~0.1 s, limit hits ~20 ms (`step-bo-7-1-metrics-load`, `npm run test:load`, run on its own in CI). Backoffice: signing, schema checks and P&L math for every cost page over 366 days and Metrics over 92 days < 0.1 s each (`step-7-1-load`) |

## How to repeat this review

1. Backoffice: `npm test -- --ci __tests__/step-7-1-* __tests__/step-1-3-route-permissions.test.ts __tests__/step-1-1-security-headers.test.ts`.
2. Klecx: `npm run check:admin-audit`, `npm run test:load` and `npm test -- --ci __tests__/step-bo-2-1-* __tests__/step-bo-7-1-*`.
3. Both: `npm run check:audit`; `gitleaks git .` (whole history).
4. Walk the tables above; update the date and any row that changed.
