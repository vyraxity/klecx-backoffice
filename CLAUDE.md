# CLAUDE.md — Klecx Backoffice

Context for Claude Code sessions in this repository. Read this first, then the guide.

## What this is

**Klecx Backoffice** is the internal admin app for **Klecx** (the AI workspace app in `vyraxity/klecx`). It lets Vyraxity staff manage accounts, billing, credits, support, feature switches and background jobs without database edits, and shows **cost against revenue**, including each AI call's estimated provider cost, **without exposing what people wrote**. **Klecx and Klecx Backoffice are products of Vyraxity, Lagos, Nigeria.**

- **The plan:** `Klecx_Backoffice_Implementation_Guide.md` (this repository). Part A = architecture and rules (read it before any step), Part B = the steps, Part C = which `ADMIN_CONSOLE.md` entry each step covers, Part D = open decisions.
- **Where the needs come from:** `ADMIN_CONSOLE.md` in `vyraxity/klecx` (entries §1–§25 as of 2026-11-30). New entries keep being added there by Klecx steps; when one appears, add it to the guide (a step, or an existing step's scope) and to Part C.
- **Klecx's own context** is its `CLAUDE.md`. Read the parts that matter for a [K] step (rules, key decisions, commands, how to run its checks in a cloud session).

## Progress (update in every PR)

- **Guide written:** 2026-11-30 (version 1.1: owner's answers to Part D, Admin role, four eyes, per-step repositories).
- **Done:** Step 1.1 (repository scaffold, 2026-11-30, PR #2); Step 1.2 (backoffice database and admin sign-in, 2026-11-30, branch `step/1-2-admin-auth`); Step 2.1 [K] (admin API authentication in Klecx, 2026-12-10, Klecx branch `step/bo-2-1-admin-api-auth`); Step 1.3 (roles, permissions and admin management, 2026-12-10, branch `step/1-3-roles-permissions`); Step 3.1 [K] (provider price book and per-call cost records in Klecx, 2026-12-10, `vyraxity/klecx#35`, Klecx branch `step/bo-3-1-cost-records`). **Wave 1 is complete.** Step 2.2 (Klecx client and connection page, 2026-12-11, PR #17); Step 1.4 (console shell and design, 2026-12-11, PR #16, branch `step/1-4-console-shell`); Step 3.2 [K] (cost rollups and admin cost API in Klecx, 2026-12-11, `vyraxity/klecx#38`, Klecx branch `step/bo-3-2-cost-api`). **Wave 2 is complete.** Step 4.1 [K+B] (find a person and the account page, 2026-12-11, `vyraxity/klecx#39` (Klecx branch `step/bo-4-1-user-lookup`) and PR #20, branch `step/4-1-user-lookup`, here). Step 3.4 (vendor invoices, fixed costs and calibration, 2026-12-11, PR #19, branch `step/3-4-pnl-invoices`). Step 3.3 (cost dashboards, 2026-12-11, PR #21, branch `step/3-3-cost-dashboards`).
- **Next:** the rest of Wave 3: Step **6.1** (plan in `docs/implementation-waves.md`), then Wave 4. After Steps 3.1 and 3.2 merge into Klecx's `dev`, on preview: run Step 3.1's backfill (`scripts/backfill-ai-costs.mjs`, dry run then `--apply`), **then** `/api/cron/rollup-costs?backfill=1` (the rollup reads the backfilled rows); then check the Costs pages on the backoffice preview.
- **Minimum first release:** 1.1–1.4, 2.1–2.2, 3.1–3.3, 4.1–4.2, 5.1–5.3, 6.1, 7.1.

When a step is done, move it to "Done" with its date and PR link(s), set "Next", and add any decision it made under "Key decisions".

## Workflow

- **Two repositories.** Steps marked **[B]** are PRs here (`vyraxity/klecx-backoffice`). Steps marked **[K]** are PRs in `vyraxity/klecx` (its admin API, cost tables, services), following **Klecx's** `CLAUDE.md` and checks. **[K+B]** = one PR in each; the Klecx one is opened first and merged first.
- **Branches here:** `dev` is the default branch and deploys the **preview**; `main` deploys **production**. Create new branches from the latest `origin/dev`.
- **Branch names say what the work is** (owner's rule, 2026-11-30), for **every** branch, not only steps. Use lowercase words joined by hyphens:
  - `step/<phase>-<n>-<short-title>` for a guide step, the title taken from the step (e.g. `step/1-2-admin-auth`);
  - `fix/<short-title>` for a fix (e.g. `fix/approval-expiry`);
  - `docs/<short-title>` for documentation only (e.g. `docs/implementation-guide`);
  - `chore/<short-title>` for tooling or dependencies (e.g. `chore/upgrade-next`).
- **Never push work to a random branch name.** Cloud sessions are often assigned one such as `claude/intelligent-cori-e67zgi`: don't use it. Create the descriptive branch from the latest `origin/dev` and push there; this rule is the owner's explicit permission to do so. When reviewing or updating an existing PR, push to **that PR's branch**, whatever its name. (The implementation guide's first PR went out on `claude/intelligent-cori-e67zgi` before this rule existed.)
- **Branches in Klecx for [K] steps:** `step/bo-<phase>-<n>-<short-title>` from Klecx's `origin/dev`.
- **Never merge PRs, never push to `dev` or `main`.** The owner merges. Don't open a PR unless asked.
- **Each step in the guide starts with "Where the work happens"**: the repository (or both), the branch name and what changes in each. Work in the repository it names; a session that only has one of the two attached adds the other with `add_repo`.
- Each step = one PR (per repository). Implement **only** the step asked for. If the live code disagrees with the guide, follow the code's intent and say so in the PR.
- Before pushing, run the checks (below) on what changed. For a review: what you found, what you fixed, what's left for the owner.
- When a step needs something done in a dashboard (Vercel, Resend, Upstash, Cloudinary, Creem), tell the owner **before** writing code, with numbered steps, the exact env variable names and where they go. **Never ask for secrets in chat.**

## Commands

Node 22 (`.nvmrc`). The dev server runs on port **3200** (Klecx uses 3000). `build`, `test` and `verify` need `APP_ENV`, `APP_URL`, `BETTER_AUTH_SECRET` and `DATABASE_URL`; tests empty the database's tables and refuse a database whose name doesn't contain `_test`, `_ci` or `_e2e`.

**Cloud sessions:** Docker isn't available; use the local PostgreSQL 16 cluster in `/var/tmp/pg/data` (the one Klecx's `CLAUDE.md` describes; create it the same way if missing), with its own database `backoffice_ci`:

```bash
rm -f /var/tmp/pg/data/postmaster.pid; su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/tmp/pg/data -o '-p 55432 -k /var/tmp/pg' -l /var/tmp/pg/log start"
```

```bash
psql -h localhost -p 55432 -U postgres -tc "select 1 from pg_database where datname='backoffice_ci'" | grep -q 1 || psql -h localhost -p 55432 -U postgres -c "create database backoffice_ci"
```

```bash
export APP_ENV=local APP_URL=http://localhost:3200 BETTER_AUTH_SECRET="test-dummy-auth-secret-at-least-32-chars!" DATABASE_URL="postgresql://postgres:postgres@localhost:55432/backoffice_ci"
```

Migrations: `npx prisma migrate dev --create-only --name <name>`, rename the folder to `YYYYMMDD_name` (letter suffix for a second one the same day), then `npx prisma migrate deploy` and `npx prisma generate`. Never edit a merged migration. Walking through the sign-in pages in a browser: `npm run build`, `npx next start -p 3200`, `npm run bootstrap:owner -- --email owner@example.com`, then Playwright (pre-installed; `PWNED_PASSWORD_CHECK=false` avoids the network lookup); compute codes with `createOTP` from `@better-auth/utils/otp` (see `test-utils/auth.ts`).

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test -- --ci
```

```bash
npm run build
```

```bash
npm run check:audit
```

```bash
npm run verify
```

`verify` (`scripts/verify.sh`) runs what CI runs: Prisma validate, migrate deploy, the schema-vs-migrations diff, lint, typecheck, tests, build, audit. CI also runs Gitleaks; in a cloud session, run it on the branch's commits: `go install github.com/zricethezav/gitleaks/v8@v8.28.0` (into the scratchpad), then `gitleaks git --log-opts="origin/dev..HEAD" .`. Tests live in `__tests__/` as `step-<phase>-<n>-<name>.test.ts(x)`; server code by default, components add `/** @jest-environment jsdom */`.

## Rules for every change (summary of guide A7)

1. **Permissions everywhere:** every backoffice screen, server action and API route calls `requirePermission()`; every Klecx admin route declares `route({ admin: "<permission>" })`. Tests list every route with its permission.
2. **The backoffice never connects to Klecx's database.** All Klecx data goes through Klecx's `/api/v1/admin/*` with a signed admin token (guide A2).
3. **No business rule written twice:** Klecx admin routes call Klecx's existing services.
4. **Privacy (guide A4):** the backoffice never receives prompts, answers, threads, notes, documents, file contents or workspace/project titles, and no per-call list of a person's AI usage (aggregates only). Klecx admin responses are allow-listed DTOs, checked by a forbidden-key test. Personal details (name, email, username) need `users.pii`.
5. **Every write is audited in both apps** (backoffice `admin_audit_log`, Klecx `audit_logs` with `actor_type = ADMIN`), with a reason and an idempotency key.
6. **High-impact actions** confirm and, where the guide's A3 says, require step-up (a fresh TOTP code).
7. **No secrets in git, chat or logs.** `.env.example` holds placeholders. Treat both repositories as public.
8. **Tests ship with the feature.**
9. **Copy must be true:** a button exists only when its action works end to end.
10. **Money in micro-USD integers**, days in UTC; cost formulas only as in guide A5.

## Environments

| Backoffice | Branch | Manages Klecx at | `KLECX_AUDIENCE` |
|---|---|---|---|
| local (`localhost:3200`) | any | `localhost:3000` | `klecx-local` |
| preview | `dev` | `dev.klecx.com` | `klecx-preview` |
| production | `main` | `klecx.com` | `klecx-production` |

Each environment has its own backoffice database and its own signing key pair. Only `dev` and `main` deployments get a signing key.

## Key decisions

- **2026-11-30 — Architecture:** separate app and database; all Klecx access through Klecx's admin API with per-request Ed25519-signed tokens (60 s, audience-bound, replay-protected, bound to method/path/body). Answers the open question in Klecx's `ADMIN_CONSOLE.md`.
- **2026-11-30 — Two databases, nothing synced:** Klecx's database stays the only home of Klecx data; the backoffice reads and changes it only through Klecx's admin API. The backoffice's own database holds only admin-side data (staff accounts, roles, sessions, its audit log, approvals, internal notes, invoices, cost settings).
- **2026-11-30 — Staff accounts:** invite-only, email + password + mandatory TOTP (limit to company domains later with `ALLOWED_ADMIN_EMAIL_DOMAINS`), 8 h sessions / 30 min idle. Roles are sets of permission strings. Built-in: **Owner** (exactly one; transferred, never assigned), **Admin** (any number; everything the Owner can do except act on the Owner's account or transfer ownership; stands in when the Owner is away), Support, Billing, Trust & Safety, Operations, Finance; custom roles allowed.
- **2026-11-30 — Four eyes:** a second staff member approves credit adjustments above the requester's role limit (always above 5,000 credits) and IP reveals (Owner or Admin approves; 1 hour). Nobody approves their own request.
- **2026-11-30 — IP addresses:** never shown by default; only after an approved reveal, audited in both apps.
- **2026-11-30 — Domains:** `backoffice.klecx.com` (production), `backoffice-dev.klecx.com` (preview). **English only.**
- **2026-11-30 — Creem fees:** 3.9 % + $0.40 per payment (default cost setting). **Cloudinary usage API:** yes, read-only key.
- **2026-11-30 — Per-call cost rows:** kept in Klecx, never shown in the backoffice (aggregates only); a four-eyes numbers-only drill-down can be added later if needed.
- **2026-11-24 (Klecx) — Standard Reasoning is charged at $1.50 / $7.50 on purpose** (the provider's price from 2027-01-01). The provider price book changes only what the cost dashboards call provider cost, never what Klecx charges.
- **2026-11-30 — Costs:** per-call cost rows written by Klecx when a call finishes (`ai_cost_records`, no content, no foreign keys), using a **provider price book** separate from the credit catalog, rolled up daily; the backoffice reads aggregates only.
- **2026-11-30 — Scaffold (Step 1.1):** security headers are set in `proxy.ts` on every path (matcher `/:path*`) from `lib/security/headers.ts`; pages get a per-request CSP nonce, so the root layout reads `headers()` and every page renders dynamically. `server/env.ts` is validated at server start (`instrumentation.ts`); preview and production need an `https://` `APP_URL`. `check:audit` audits production dependencies only (`--omit=dev`, like Klecx). Jest config is `jest.config.mjs` (no `ts-node`).
- **2026-11-30 — Admin sign-in (Step 1.2):**
  - **No Better Auth HTTP route.** Every sign-in step is a server action (`app/(auth)/actions.ts`) that calls `auth.api` through `server/auth/flows.ts`, where the rate limits apply (per IP and per email, `server/rate-limit.ts`). Nothing of Better Auth is reachable from the browser, so sign-up and every management endpoint are closed by construction. `server/auth/auth.ts` (`getAuth()`): `user.modelName = "admin"`, `disableSignUp`, `twoFactor` (no "trust this device"), cookies prefixed `klecx-backoffice` (they would otherwise mix with Klecx's on `localhost`), Better Auth's logs routed through `log` without their arguments.
  - **Sessions:** idle 30 min (`expiresIn`), pushed back every 5 min (`updateAge`) by `<SessionKeepAlive>` calling a server action on keyboard/pointer activity, because pages rendered on the server can't renew the cookie. Hard limit 8 h from sign-in in `getAdminSession()`. `requireAdmin()` (pages, server actions) / `requireAdminForApi()` (route handlers) also end every session of an admin that is no longer ACTIVE or no longer on an allowed domain.
  - **Two-factor setup order:** password → QR → **backup codes shown and saved before** the first code → the code turns it on and the action redirects to the console. Turning it on replaces the session, and the page can't re-render with the old cookie, so the codes can't come after.
  - **Referrer-Policy is `same-origin`, not the guide's `no-referrer`:** with `no-referrer`, browsers send `Origin: null` on same-site POSTs and Next.js refuses every server action.
  - **Invitations** store `roleKeys` (e.g. `["owner"]`), not role ids (role keys never change); `acceptInvitation()` turns them into `admin_roles` rows (Step 1.3). "An Owner exists" = someone holds the `owner` role, or a pending, unexpired Owner invitation exists. The admin row is created as `INVITED` at invitation time; acceptance sets the name and password and makes it `ACTIVE`; there is no sign-in without a password. `scripts/bootstrap-owner.mjs` repeats `createInvitation()`'s rules in plain SQL (it runs without the app's TypeScript); the tests run it.
  - **Sign-in alert email** only for full sign-ins (after the code), not for the password-only session that can reach nothing but the setup page.
  - **Deployed environments** require `RESEND_API_KEY`, `EMAIL_FROM`, `UPSTASH_REDIS_REST_*` (`server/env.ts`); locally emails are printed and rate limits are in memory. Only the `dev` preview build and production builds migrate (`scripts/migrate-on-build.mjs`, by branch name: no `MIGRATE_ON_PREVIEW` variable). `package.json` `overrides` pins `effect` under `@prisma/config` to `^3.22.5`, as in Klecx (same advisory): remove it with Klecx's.
- **2026-12-10 — Roles and permissions (Step 1.3):**
  - **The catalog is code:** `lib/permissions/catalog.ts` (A3's table, `BUILT_IN_ROLES`). Built-in roles' ids equal their keys (`owner`, `admin`, `support`, `billing`, `trust_safety`, `operations`, `finance`); their **permissions are read from the catalog at runtime**, not from the row, so they can't drift or be edited. The migration seeds the rows (and gave roles to invitations accepted before roles existed); `syncBuiltInRoles()` runs at server start (`instrumentation.ts`) for names/descriptions/limits. Custom roles get a key `custom_<slug>_<hex>`; roles are never deleted (no button).
  - **Checks live in services**, which take an `Actor` (`server/authz/permissions.ts`): `authorize(actor, perm, { stepUp })` audits a refusal and throws `Refused`. Pages call `requirePermission(perm)` (→ `/forbidden`; `null` = any staff member), API routes `requirePermissionForApi()`, server actions `runAdminAction()` (`server/authz/actions.ts`). Every page and API route is listed in `lib/permissions/routes.ts`; `__tests__/step-1-3-route-permissions.test.ts` fails for one that isn't, or doesn't check it.
  - **Guards beyond the guide's:** nobody acts on their own account in the Admins screen (no self-lockout or self-promotion); nobody acts on someone holding a permission they don't hold; giving *or taking away* a role needs its permissions and credit limits (per-adjustment and daily) to be within one's own; a custom role's limits are at most 5,000.
  - **Step-up** = a fresh authenticator code (not a backup code) checked against Better Auth's stored secret without its endpoints (`server/authz/step-up.ts`), kept on the session (`sessions.step_up_at`) for 5 minutes; 5 tries per 10 minutes per admin. Forms open the code dialog when an action answers `step_up_required` and retry (`useAdminAction()`).
  - **One Owner** is enforced twice: the app takes `pg_advisory_xact_lock('backoffice:owner')` (invitations, transfers, bootstrap script), and a trigger on `admin_roles` refuses a second holder. Accepting ownership removes the new Owner's Admin role and gives the old Owner the Admin role.
  - **Audit log:** `admin_audit_log` ids are UUID v7 (cursor = id); a trigger refuses UPDATE and DELETE (tests empty it with TRUNCATE). `metadata` keeps only id-like strings, numbers and booleans (`sanitizeAuditMetadata()`); refusals are audited too (`result = refused`); the CSV export is itself audited and formula-safe.
  - **Resend and renew an invitation** (owner asked, 2026-12-10; `reissueInvitation(actor, adminId, "resend" | "renew", reason)` in `server/services/admins.ts`): only the token's hash is stored, so both issue a **new token on the same invitation row** and the old link stops working. **Resend** only while it's valid (same expiry); **renew** only once it has **expired unaccepted** (new 48 h). Revoked or accepted → 409 (invite again). Same guards as inviting: `admins.manage` + step-up, the sender must be able to give the invitation's roles, never the Owner's invitation (`bootstrap:owner`), the email domain is re-checked; 5 per hour per invited person (`invitation:resend`); audited `admin.invitation_resent` / `admin.invitation_renewed`. If the email fails, the link is shown to the sender, as when inviting. `listAdmins()` returns `invitation: { state: pending | expired | none, expiresAt }`.
  - **Approvals** (`server/services/approvals.ts`, guide said `server/approvals.ts`): IP reveals need the Owner or an Admin **role**, not just `approvals.decide`; refusing needs a note; an approved credit adjustment runs within 24 h of approval (`validUntil`), once, by the requester or the approver, inside the caller's transaction (`consumeApproval(tx, …)`). Without `approvals.decide`, the history shows only one's own requests. Nothing creates requests yet (Steps 4.1 and 5.2).
  - **Navigation for Step 1.4:** `lib/permissions/nav.ts` (`navFor(permissions)`, groups Overview · People · Support · Billing · Costs · Operations · Admin) lists only screens that exist; `<Can>` / `PermissionsProvider` in `components/permissions/can.tsx`. The console layout shows a plain nav row until 1.4.
- **2026-12-10 — Admin API authentication in Klecx (Step 2.1, details in Klecx's `docs/admin-api.md`):**
  - **The token contract Step 2.2 must sign:** header `alg: EdDSA`, `kid` = `BACKOFFICE_KEY_ID`; claims `iss: "klecx-backoffice"`, `aud` = `KLECX_AUDIENCE`, `sub` (admin id), `email`, `perms` (string array), `jti` (16–128 chars, unique), `iat`, `exp` (**at most 60 s after `iat`**), `htm` (method), `htu` (path + query exactly as requested), `bh` = base64url SHA-256 of the body exactly as sent (**required for every method except GET/HEAD**; the hash of `""` for an empty body), optional `rid` (request id, ≤ 128) and `reason` (≤ 500). Writes send `Idempotency-Key`. Klecx stores `rid`, `reason` and the idempotency key in its `audit_logs` row.
  - **Answers:** `{ data }` on success; refusals are 401 `admin_token_invalid` (any token problem; the cause is only in Klecx's logs) and 403 `admin_permission_missing` (`details.permission`); 429 `rate_limited` above 300 calls a minute per admin.
  - **`GET /api/v1/admin/meta`** (any valid token, no permission): `{ environment, version, permissions, routes: [{ method, path, permission | null }] }`, for the connection page and the contract test.
  - **Klecx's copy of the catalog** is `lib/admin/permissions.ts`: a new permission goes into the backoffice catalog first, then there.
  - **Every Klecx admin answer goes through an allow-list DTO** (`lib/schemas/admin/responses.ts` in Klecx); the backoffice's zod schemas in `lib/schemas/klecx/*` mirror them.
  - **Keys:** `node scripts/generate-signing-key.mjs <local|preview|production>` in Klecx prints `BACKOFFICE_KEY_ID`, `BACKOFFICE_SIGNING_KEY` (backoffice) and `BACKOFFICE_PUBLIC_KEYS` (Klecx). Until the backoffice screens exist, `scripts/admin-call.mjs` in Klecx signs a single call from a terminal (preview and production refuse the old cookie path).
- **2026-12-10 — Provider price book and per-call cost records (Step 3.1 [K], Klecx `vyraxity/klecx#35`; details in Klecx's `CLAUDE.md`):**
  - **Where:** Klecx's `lib/ai/provider-prices.ts` (what the provider bills, dated, `PRICE_BOOK_VERSION`) is separate from its credit catalog (what Klecx charges, unchanged); `generationCostUsd()` reads it, so Klecx's metrics show Standard Reasoning at $0.75 / $3.75 until 2027-01-01. Rows: `ai_cost_records` (ids, counts, micro-USD; no workspace id, no content, no foreign keys), written by `recordAiCost()` after each settle/release and by the `record-ai-costs` job; `scripts/backfill-ai-costs.mjs` for older calls (`price_book_version = "backfill"`). Amounts are `Int` micro-USD per row: Step 3.2's sums must use `BIGINT`.
  - Every finished `Generation` (`COMPLETED`, `FAILED`, `CANCELLED`) gets an `ai_cost_records` row (including zero-usage failures, with 0 cost/credits), so `record-ai-costs` never re-scans failed calls and Step 3.2's `cost_daily.failed_calls` counts all failures accurately.
  - Non-`COMPLETED` `SPEECH` calls record `0` audio seconds / `0` chars / `$0` provider cost because Klecx stores the pre-call estimate in `Generation.usage` while `RUNNING` and leaves it on failure.
  - Realized value applies `payerUsdPerCredit` only to credits drawn from the plan allowance (`plan_delta`); admin-granted top-up credits (`topup_delta`) are valued at `$0` (A5).
  - First-turn workspace titles (`generateWorkspaceTitle`) record a `TITLE` `Generation` (`workspaceId: null`, 0 credits) and its `ai_cost_records` row; `QUESTION_BATCH`, `DOCUMENT_REVIEW` and `IMAGE` now also persist `usage` on `Generation` at completion so daily cost sums match `/api/v1/admin/metrics`.

- **2026-12-11 — Quiet start-up logs:** every `pg` connection string goes through `pgConnectionString()` (`lib/db/pg-connection-string.mjs`: `sslmode=prefer|require|verify-ca` → `verify-full`, which pg 8 already applies, so its SECURITY WARNING stops; same helper as Klecx). `nextCookies()` stays the last Better Auth plugin (a test checks it). Test: `__tests__/fix-pg-sslmode-warning.test.ts`.
- **2026-12-11 — Console shell and design (Step 1.4):**
  - **Person-page URLs (agreed for Steps 3.3, 4.1–5.3):** `/people/[userId]` (Overview) with tabs as sub-routes `/people/[userId]/<tab>` (`personPath()` in `lib/routes/people.ts`).
  - **Shared components (`components/shared/`):** `PageHeader`, `DataTable` (URL-synced cursor pagination, sorting and filters; scrollable card on narrow viewports), `KeyValue`, `StatusBadge`, `Money` (BigInt micro-USD formatter in `lib/format/money.ts`), `Credits` (`lib/format/credits.ts`), `DateTime` (local `Intl` display after hydration with exact UTC tooltip), `ConfirmDialog` (portal modal naming target and effect, required reason by default, optional typed confirmation), `ReasonField`, `EmptyState`, `ErrorState` (displays traceable request id). `components/admin/page-header.tsx` and `components/admin/reason-field.tsx` delegate to `components/shared/` so Step 2.2's connection page kept working.
  - **Keyboard (review fixes):** modals (`ConfirmDialog`, the mobile drawer) use `useModalFocus()` (`lib/a11y/use-modal-focus.ts`): focus moves in (first text field, else `[data-autofocus]`/first control), Tab stays inside, Escape closes, focus returns to the opener; a modal opened above another (the step-up dialog) keeps its own keys. The admin menu follows the menu-button pattern (arrows, Home/End, Escape back to the button). A `ConfirmDialog` stays open while its action runs, so a refusal is shown in it. `/account` lists only sessions that can still be used (not idle-expired, within 8 h of sign-in).
  - **Theme switching (CSP-safe):** `klecx-backoffice-theme` cookie (`system` | `light` | `dark`) is read server-side in `app/layout.tsx` to set `<html data-theme>` without inline scripts or FOUC, and updated client-side by `ThemeSwitcher`.
  - **Navigation & placeholders:** `lib/permissions/nav.ts` keeps only working screens in `NAV_ITEMS` (empty groups hidden) and lists `CONNECTION_NAV_ITEM` (`/admin/connection`, `settings.manage`, Step 2.2). Top bar renders a disabled `GlobalSearchPlaceholder` until Step 4.1 fills it; `ConsoleShell` exposes an optional `banner` slot for Step 6.1.
  - **Admin's own account page (`/account`, `requirePermission(null)`):** backs the top-bar admin menu (Profile, Two-factor, Sessions, Sign out) and provides "Sign out everywhere" (`endOwnSessions()` in `server/services/account.ts`, audited `admin.signed_out_everywhere`).

- **2026-12-11 — Klecx client and connection page (Step 2.2):**
  - **One way to call Klecx:** `klecxFor(actor)` (`server/klecx/client.ts`) → `get(path, schema)` / `post|put|patch(path, body, schema, { idempotencyKey, reason?, audit })` / `request()` (adds latency and attempts). Only routes in **`KLECX_ROUTES`** (`lib/klecx/routes.ts`, mirror of Klecx's `server/admin/routes.ts`) can be called; the client refuses (audited, `Refused("forbidden")`) **before sending** when the admin lacks the route's permission, so services pass no permission. Every write is audited by the client itself (`audit.action`, result `ok` / `refused` for a Klecx 4xx / `error`, metadata `klecxStatus`, `klecxCode`, `klecxRequestId`, `idempotencyKey`). The backoffice request id is sent as `x-request-id`, which Klecx adopts, so one id follows a call in both apps' logs and audit rows. Errors are `KlecxError` (`toView()` for pages): Klecx's code, or `klecx_not_configured` / `klecx_unreachable` / `klecx_timeout` / `klecx_bad_response`.
  - **Env:** the four Klecx variables are **optional** (all or none), so preview branches without the `dev`-scoped key still build; `KLECX_AUDIENCE` must be `klecx-<APP_ENV>`; the signing key is checked (private Ed25519 JWK, same `kid`) without echoing it. Added beyond the guide: `KLECX_PROTECTION_BYPASS` (Vercel deployment protection on Klecx) and `KLECX_FAKE` (local only).
  - **Fake Klecx** (`server/klecx/fake.ts`): verifies tokens like Klecx (signature, aud, `htm`/`htu`/`bh`, single-use `jti`, permission), serves every route of the recorded `meta` with its permission; behaviour per route in `FAKE_ROUTES` (`meta`, `features` GET/PUT so far; others 501 `not_in_fake`). Tests: `fakeKlecx.reset() / failNext() / hangNext() / setMeta() / requests`.
  - **Contract:** `checkKlecxContract()` (`lib/klecx/contract.ts`) — Klecx's permissions all in the catalog, every `KLECX_ROUTES` entry served with the same permission, Klecx's environment = our audience; catalog permissions Klecx lacks are listed, not a failure. The test runs on `lib/klecx/recorded-meta.json` (re-record: see the test) and, with the optional `klecx-contract` CI job, on preview's live `meta`.
  - **Connection page** at `/admin/connection` (waves plan, not `/connection`), nav "Connection" in Admin (`settings.manage`).
- **2026-12-11 — Cost rollups and admin cost API (Step 3.2 [K], Klecx branch `step/bo-3-2-cost-api`; details in Klecx's `docs/admin-api.md`):**
  - **Creem webhook payload (`docs.creem.io`, verified 2026-12-11):** `subscription.paid`'s `last_transaction.amount_paid` **includes** `tax_amount` and carries **no fee field** (nor does `GET /v1/transactions`). `revenue_daily` therefore strips `tax_amount` to store ex-tax `gross_revenue_micro_usd` (and proportionally on refunds/disputes), stores tax separately in `tax_micro_usd`, and leaves `fee_micro_usd` null until Creem reports fees (the backoffice applies its configured 3.9 % + $0.40 fee rate in Step 3.4). Duplicate manual webhook resends are deduplicated by transaction / refund / dispute id.
  - **Daily tables only:** besides `cost_daily`, `cost_daily_accounts`, `revenue_daily`, and `usage_snapshot_daily` (all micro-USD/token/byte sums in `BIGINT`), Klecx adds `cost_daily_user_breakdown` (`(day, user_id, scope, kind, model_key)` where `scope` is `PAID_BY_USER` vs `OTHER_WORKSPACE`, no workspace ids) so `GET /api/v1/admin/users/:id/costs` never scans `ai_cost_records`, and `email_send_daily` (atomic best-effort counter in `server/email/send.ts` for non-notification emails, with `notify.ts` setting `fromNotification: true` to avoid double-counting `notifications.email_status = 'SENT'`). `usage_snapshot_daily` also captures read-aloud cache totals (entries, bytes, seconds) for Step 6.5 and paying accounts per plan & interval for `unit-economics`. Storage and paying counts can only be read live, so they are captured for **today** only (`captured_at`); a day first rolled up by a backfill answers `captured: false` with those values `null` (review fix).
  - **Contract for Step 3.3 / 4.1:** 7 read-only routes accepting inclusive UTC calendar days (`from`/`to` as `YYYY-MM-DD`, default 30 days, ≤ 366): `GET /api/v1/admin/costs/summary|timeseries|breakdown|unit-economics`, `GET /api/v1/admin/usage/snapshot` (`costs.read`), `GET /api/v1/admin/costs/top-accounts` (`costs.accounts`; `email: null` without `users.pii`), `GET /api/v1/admin/users/:id/costs` (`costs.accounts`). Money is a JSON **number** of micro-USD (integers well below 2^53), not a string: Step 3.3 converts with `BigInt(n)` before `Money`. Hourly `rollup-costs` job recomputes yesterday + today idempotently and supports `?backfill=1` or `?from&to` on `/api/cron/rollup-costs`.
- **2026-12-11 — Cost dashboards (Step 3.3, PR #21; started by Antigravity, finished after Steps 3.4 and 4.1 merged):**
  - **Pages:** `/costs` (Summary), `/costs/explorer`, `/costs/plans` (`costs.read`), `/costs/top-accounts` (`costs.accounts`; each row links to `/people/<userId>`, Step 4.1's page). The person page's Costs tab is **Step 4.1's**. Nav order in Costs: Summary, Explorer, Plans, Top accounts, then Step 3.4's Monthly P&L, Vendors & invoices, Cost settings; `NavItem.exact` so "Summary" (`/costs`) isn't active on its sub-pages.
  - **Data:** `server/services/costs.ts` loaders return `{ ok, data } | { ok: false, error: KlecxErrorView }` (a refusal still throws); zod mirrors of Klecx's DTOs in `lib/schemas/klecx/costs.ts` (checked field by field against Klecx `dev`; Step 3.4's narrower `cost-summary.ts` and Step 4.1's `user-costs.ts` stay as they are); micro-USD numbers → `BigInt(Math.round(n))` before `Money`.
  - **Net revenue after fees:** Overview and Summary show ex-tax gross − refunds − **Creem's fee**, computed like the Monthly P&L (`netRevenueOf()`: Klecx's reported fee if it ever sends one, else `paymentFeeEstimate()` with the cost settings in force for the period's last month), marked "estimated". Breakage and the Plans page's per-account margin stay **before fees** (Klecx's numbers).
  - **Overview:** only the cost cards (MTD net revenue, AI provider cost, call margin, paying accounts per plan, credits used, search free tier) and only with `costs.read`. Alerts / failed jobs / billing events cards come with 6.3 / 6.4 / 5.3; `metrics.read`-only admins see no metric cards until Step 6.2.
  - **Ranges:** presets 7d / 30d / 90d / month / **last month** (added) / custom, UTC days, ≤ 366 days (Klecx's limit); every card shows the change vs the previous period of equal length.
  - **Charts:** Recharts (new dependency), one categorical palette (`--chart-1..8` in `globals.css`, `lib/costs/palette.ts`, colour fixed per series key), every chart has a Table view (`ChartCard`). Every number has an A5 formula tooltip (`COST_FORMULAS` in `lib/costs/labels.ts`, `FormulaTooltip`: `hidden` while closed, so it can't widen the page on phones), "estimated" badge where applicable.
  - **CSV export:** `GET /api/costs/export` (`costs.read`, audited `costs.exported`), formula-safe cells (`lib/format/csv.ts`).
  - **What-if (`lib/costs/what-if.ts`, browser only, nothing saved):** realized value scales with each plan's $/credit (top-ups stay at $0); provider cost scales by a multiplier computed on the last 30 days' per-model breakdown with the current vs edited provider prices (preset: Jan 2027 price changes). Its price copy must equal Klecx's `lib/ai/provider-prices.ts`, and its per-model formula Klecx's `generationCostUsd()` (Standard's audio tokens at Standard's input price). Math tested against fixtures.
  - **Fake Klecx:** `server/klecx/fake-costs.ts` builds deterministic demo numbers for every cost route; `/costs/summary` and `/usage/snapshot` answer Step 3.4's per-month values once a test sets any (`setCostMonth`, `setStoredBytes`), else the demo numbers; `users/:id/costs` answers only for people the fake knows (Step 4.1's `addUser`, demo `usr_demo`). `fakeKlecx.setCostOverrides()` replaces any answer in a test.

- **2026-12-11 — Find a person and the account page (Step 4.1 [K+B], Klecx `vyraxity/klecx#39`):**
  - **Klecx routes** (`users.read`): `GET /api/v1/admin/users/search?q=`, `/users/:id`, `/users/:id/audit?cursor`; `/users/:id/sign-in-ips` (below). Name, email, username and sign-in providers only with `users.pii`; otherwise Klecx sends the email masked (`j•••@g•••.com`) and email-prefix search is off. "Last sign-in" = the newest stored session's start (Klecx keeps no sign-in log).
  - **IP reveals:** the guide's `users.ip` isn't a catalog permission. The route needs `users.ip.request` **and** two new token claims, `ipSubject` (the person's id) and `approvalId`. `klecxFor(actor).get(..., { ipReveal })` signs them only for that route, only for GET, only when the path's id equals the subject and the `approval_requests` row is an APPROVED, unexpired `ip_reveal` requested by this admin for this person (`checkIpReveal()` in `server/klecx/client.ts`); otherwise an audited refusal before sending. Each view is audited `user.ips_viewed` here and `ADMIN_VIEWED_IPS` in Klecx, both with the approval id.
  - **Person page:** `/people` (search; one exact match opens the person), `/people/[userId]` with tabs from the registry `lib/people/tabs.ts` (`personTabsFor(permissions)`, ordered by `order`: Overview 10, Costs 40, History 90) and Overview panels from `components/people/overview/index.ts` (`OVERVIEW_PANELS`). **Steps 4.2–5.3 add a tab = one registry entry + a page folder; a panel = one entry + one component**, without touching each other's files. The layout needs `users.read` or `costs.accounts` (so Finance can open the Costs tab); data is loaded once per request (`app/(console)/people/[userId]/load.ts`, React `cache()`), so `user.viewed` (written only with `users.pii`, no metadata) is one row per page view.
  - **History tab** merges Klecx's audit rows with this app's `admin_audit_log` rows about the person (`target_type = user`), 50 per page, two cursors in the URL (`k`, `b`; an empty value = that side is done).
  - **Costs tab** (moved here from Step 3.3 by the waves plan): `GET /api/v1/admin/users/:id/costs`, date range (UTC days), totals, a daily list with CSS bars and tables by kind and model; **no chart library** (Step 3.3 picks one for the dashboards).
  - **Internal notes** (`user_notes`, this database only, never sent to Klecx): read with `support.read` or `support.manage`, written with `support.manage`, edited only by their author (≤ 5,000 characters), audited `user_note.created` / `user_note.edited` with the note id only.
  - **Global search** in the top bar is a GET form to `/people?q=` (shown with `users.read`); the People nav item is in the People group.
  - **Fake Klecx** serves the four user routes and `users/:id/costs`, with a demo person `usr_demo` (`demo.person@example.com`) for local walkthroughs; `fakeKlecx.addUser()` in tests. `lib/klecx/recorded-meta.json` was re-recorded from Klecx's `ADMIN_ROUTES` on that branch.

- **2026-12-11 — Vendor invoices, fixed costs and calibration (Step 3.4):**
  - **Pages:** Costs → **Monthly P&L** (`/costs/pnl`, `costs.read`; `?month=yyyy-mm`, `?calibrated=1`), **Vendors & invoices** (`/costs/vendors`, `/costs/vendors/[key]`, `costs.manage`, as the guide says) and **Cost settings** (`/costs/settings`, `costs.manage`). Step 3.3's pages sit next to them in the Costs nav group.
  - **Amount used per vendor and month** (`buildPnl()` in `lib/costs/pnl.ts`, pure BigInt, tested on its own): invoiced (sum of the month's invoices) → recurring (entries in force) → calibrated estimate (only with `?calibrated=1`) → estimate. Estimates: AI = Klecx's `providerCostMicroUsd` **less the search free tier** (the month's first 5,000 requests × queries per request × $0.014, A5 §3); Creem fees = Klecx's `providerFeeMicroUsd` if ever reported, else rate × (ex-tax gross + tax) + fixed × payments; Cloudinary = a staff estimate, else the daily job's, else Klecx's average stored bytes (`/usage/snapshot`) × storage $/GB. Contribution needs Klecx's numbers; a vendor with nothing entered counts as $0 and is listed as missing.
  - **Calibration factor** = invoiced ÷ estimate for a month with both; a month without an invoice shows its estimate × the latest earlier factor as "calibrated" (never used silently).
  - **Klecx calls:** one `/costs/summary` per month to date (12, in parallel) + one `/usage/snapshot` for the span; `KLECX_ROUTES` gained those two, `recorded-meta.json` gained all seven Step 3.2 cost routes (from Klecx `dev` @ 7bd660c), next to Step 4.1's user routes, the fake answers both (`fakeKlecx.setCostMonth()`, `setStoredBytes()`), and their schemas are in `lib/schemas/klecx/cost-summary.ts`.
  - **Schema:** `vendors` (fixed list seeded by the migration, ids = keys), `cost_entries` (`kind` invoice | estimate | recurring with `endMonth`; `source` manual | cloudinary_usage; USD micro amount + optional `currency`/`originalAmount`; never deleted: `removedAt`), `cost_settings` (one row per `effectiveFrom` month; defaults 3.9 % + $0.40 in code), `vendor_budgets` (per vendor from a month; set on the vendor page; Step 3.5 reads them), `cloudinary_usage_daily`. Every change is audited with `costs.manage` (`cost_entry.created|removed|ended`, `cost_settings.updated`, `vendor_budget.updated`, `cost.cloudinary_usage_recorded`); notes stay out of the audit metadata.
  - **Scheduler (owner to confirm):** Vercel Cron, daily, `vercel.json` → `GET /api/cron/cloudinary-usage` with `Authorization: Bearer CRON_SECRET` (`server/cron.ts`; no secret = every call 401). Cron routes are listed in `CRON_ROUTES` and checked by the route-permission test instead of a permission. Vercel runs crons on production only: preview uses "Fetch usage now" on the Cloudinary vendor page. `docs/scheduled-jobs.md`.
  - **Cloudinary usage:** `GET https://api.cloudinary.com/v1_1/<cloud>/usage`, Basic auth with `CLOUDINARY_USAGE_API_KEY`/`_SECRET` (all three variables or none), read leniently (credits, storage, bandwidth, transformations, objects; any may be missing). Not checked against Cloudinary's docs (cloudinary.com isn't reachable from the cloud session): verify with the first real run.

(Guide Part D lists the owner's answers of 2026-11-30; no decision is open.)
