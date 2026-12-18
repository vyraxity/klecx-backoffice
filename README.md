# Klecx Backoffice

The internal admin app for [Klecx](https://github.com/vyraxity/klecx), by Vyraxity (Lagos, Nigeria). Staff use it to manage accounts, billing, credits, support requests, feature switches and background jobs without editing the database, and to track Klecx's costs against its revenue, without ever seeing what people wrote.

- **Plan:** [`Klecx_Backoffice_Implementation_Guide.md`](./Klecx_Backoffice_Implementation_Guide.md) (Part A = architecture and rules, Part B = the steps).
- **Context for Claude Code sessions, progress and decisions:** [`CLAUDE.md`](./CLAUDE.md).
- **Branches:** `dev` (default, deploys the preview) and `main` (deploys production). Create branches from the latest `dev`; the owner merges.

The backoffice is a separate Next.js app with its own database. It never connects to Klecx's database: everything about Klecx goes through Klecx's admin API (`/api/v1/admin/*`) with a signed admin token (guide A2, from Step 2.1).

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 4, shadcn/ui, zod 4, pino, Prisma 7 + PostgreSQL (the backoffice's own database), Better Auth (email + password + mandatory two-factor, no sign-up), Resend (emails), Upstash Redis (sign-in rate limits). Coming in later steps: TanStack Query (1.4), `jose` (2.2), Recharts (3.3), Playwright (end-to-end journeys against a fake Klecx API). English only.

## Run it locally

Needs Node 22 (`.nvmrc`) and a local PostgreSQL database for the backoffice (not Klecx's).

```bash
npm ci
```

```bash
cp .env.example .env.local
```

Edit `.env.local`: set `DATABASE_URL` to an empty local database and `BETTER_AUTH_SECRET` to a random value. Then create the tables:

```bash
npx prisma migrate deploy
```

```bash
npm run dev
```

Open <http://localhost:3200> (Klecx itself runs on port 3000): it sends you to the sign-in page, with a grey **LOCAL** badge.

### The first account (Owner)

There is no sign-up. Create the Owner's invitation once per environment (it uses `DATABASE_URL` and `APP_URL` from `.env.local` or the shell):

```bash
npm run bootstrap:owner -- --email you@example.com
```

It prints a link valid 48 hours. Open it, set your name and a password (at least 12 characters, not one from a known data breach), then set up two-factor with an authenticator app and save the 10 backup codes. It refuses to run when an Owner already exists or has a pending invitation. Locally, emails (sign-in alerts) are printed in the terminal when `RESEND_API_KEY` is empty.

**On preview or production**, run it from your computer with that environment's values in the shell (never committed), for example:

```bash
DATABASE_URL="<the environment's database URL>" APP_URL="https://backoffice-dev.klecx.com" npm run bootstrap:owner -- --email you@example.com
```

### Staff, roles and approvals

After that, staff come only from invitations: **Admins → Invite an admin** (email + roles + a reason). On an invited person's page, **Resend the invitation email** sends a new link with the same expiry (the old one stops working) while the invitation is valid; once it has expired unaccepted, **Renew the invitation** sends a new link valid 48 hours. Roles are sets of permissions (`lib/permissions/catalog.ts`, the contract with Klecx): seven built-in roles and custom ones made in **Roles**. High-impact actions (managing admins and roles, deciding approvals, transferring ownership) ask for a fresh authenticator code, remembered for 5 minutes. Every change is in **Audit log** (append-only, CSV export). **Approvals** holds four-eyes requests. The Owner role moves only by transfer (the Owner offers it from an Admin's page; the Admin accepts on the Admins page). A staff member who lost their phone or forgot their password: the Owner or an Admin uses **Reset two-factor** or **Send a new password link** on their page. The same for the Owner, or the Owner gone for good: `npm run reset:two-factor` / `npm run password:link` / `npm run recover:ownership`, run by whoever controls the environment (`docs/runbook.md`, which also covers going live, key rotation, incidents and the monthly cost close).

### Signing in

Email and password, then the 6-digit code from the authenticator app (or a backup code, each one works once). Sessions end after **30 minutes without activity** and **8 hours** after sign-in, whatever happens. A disabled account is signed out at once.

## Checks

| Command | What it does |
|---|---|
| `npm run lint` | ESLint (Next.js rules; `console.log` is refused in app code: use `log` from `server/log.ts`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test -- --ci` | Jest (`__tests__/`) |
| `npm run build` | Prisma client, migrations (see below), production build |
| `npm run check:audit` | `npm audit --omit=dev --audit-level=high` |
| `npm run verify` | Migrations, then all of the above, in CI's order |

CI (`.github/workflows/ci.yml`) runs the same checks and Gitleaks on every push and pull request into `dev` and `main`. Tests use a real PostgreSQL database and **empty its tables**, so `DATABASE_URL` must point at a throwaway database whose name contains `_test`, `_ci` or `_e2e` (e.g. `klecx_backoffice_test`); they refuse any other name. `npm test` and `verify` read it from the shell, not from `.env.local`.

**Migrations on deploy** (`scripts/migrate-on-build.mjs`): Vercel's production build and the `dev` branch's preview build apply the migrations to their database; preview builds of other branches (unmerged PRs) don't, so an unmerged migration never reaches the preview database.

## Layout

| Path | What goes there |
|---|---|
| `app/(auth)/` | Sign-in, invitation, two-factor (Step 1.2) |
| `app/(console)/` | Signed-in screens |
| `app/api/` | The backoffice's own API for its client components |
| `server/` | Server only (`import "server-only"`): `env.ts`, `log.ts`, `rate-limit.ts`, `db/` (Prisma client), `auth/` (Better Auth, `requireAdmin()`, sign-in flows), `email/`, `authz/`, `klecx/` (the Klecx API client), `services/` |
| `prisma/` | The backoffice database's schema and migrations |
| `scripts/` | `bootstrap-owner.mjs`, `reset-two-factor.mjs`, `password-link.mjs`, `recover-ownership.mjs` (runbook), `migrate-on-build.mjs`, `verify.sh` |
| `lib/` | Isomorphic code: `schemas/`, `permissions/`, `format/`, `security/` |
| `components/` | UI (`components/ui/` = shadcn/ui) |
| `proxy.ts` | Security headers and the per-request Content-Security-Policy nonce |
| `__tests__/`, `e2e/` | Jest tests (`step-<phase>-<n>-<name>.test.ts`), Playwright journeys |

## Environment variables

Validated at start by `server/env.ts`: a missing or wrong value stops the app with a message naming it. A step that adds, renames or removes a variable updates `server/env.ts`, `.env.example` (placeholder only) and this table in the same PR. **Never commit real values**: they go in `.env.local` (not committed) and in Vercel's environment settings.

| Variable | Required | Example | Meaning |
|---|---|---|---|
| `APP_ENV` | yes | `local` | `local`, `preview` or `production`. Sets the environment badge (LOCAL grey, PREVIEW amber, PRODUCTION red) and which Klecx it may talk to (`KLECX_AUDIENCE` must be `klecx-<APP_ENV>`) |
| `APP_URL` | yes | `http://localhost:3200` | This backoffice's own address. Must be `https://` on preview and production |
| `DATABASE_URL` | yes | `postgresql://…/klecx_backoffice` | The backoffice's own database (never Klecx's). One per environment |
| `DIRECT_URL` | no | `postgresql://…` | A direct (non-pooled) connection for migrations, when `DATABASE_URL` is a pooler |
| `BETTER_AUTH_SECRET` | yes | (32+ random characters) | Signs the session cookies. Different per environment |
| `RESEND_API_KEY` | preview, production | `re_…` | Sends sign-in alerts, invitations, approval requests and ownership offers. Locally, emails are printed instead |
| `EMAIL_FROM` | preview, production | `Klecx Backoffice <backoffice@klecx.com>` | Sender, on a domain verified in Resend |
| `UPSTASH_REDIS_REST_URL` | preview, production | `https://….upstash.io` | Sign-in rate limits shared by every instance (keys prefixed `backoffice:<APP_ENV>:`; can share Klecx's Upstash database). In memory locally |
| `UPSTASH_REDIS_REST_TOKEN` | preview, production | (token) | Its token |
| `ALLOWED_ADMIN_EMAIL_DOMAINS` | no | `vyraxity.com,klecx.com` | Only these email domains can be invited or sign in. Empty = any |
| `PWNED_PASSWORD_CHECK` | no | `false` | `false` turns off the breached-password check (on by default, off under Jest) |
| `LOG_LEVEL` | no | `info` | `fatal` … `trace` or `silent` (default `info`; `silent` under Jest) |
| `KLECX_API_URL` | with the next three | `https://dev.klecx.com` | The Klecx this backoffice manages (`https://` on preview and production). Without the four Klecx variables the console runs and Admin → Connection says "not configured" |
| `KLECX_AUDIENCE` | with `KLECX_API_URL` | `klecx-preview` | The audience of the admin tokens: `klecx-local`, `klecx-preview` or `klecx-production`, matching `APP_ENV` and Klecx's `BACKOFFICE_AUDIENCE` |
| `BACKOFFICE_SIGNING_KEY` | with `KLECX_API_URL` | (private JWK) | The private Ed25519 key that signs every call to Klecx, printed by Klecx's `scripts/generate-signing-key.mjs`. **Secret.** One per environment (Vercel: Preview scoped to `dev`, and Production) |
| `BACKOFFICE_KEY_ID` | with `KLECX_API_URL` | `bo-preview-20261211-a1b2c3` | That key's id (`kid`), printed with it |
| `KLECX_PROTECTION_BYPASS` | no | (secret) | Vercel's "Protection Bypass for Automation" secret of the **Klecx** deployment, sent as `x-vercel-protection-bypass` while its deployment protection is on |
| `KLECX_FAKE` | no | `true` | Local only (refused on preview and production): talk to the in-process fake Klecx (`server/klecx/fake.ts`) instead, for tests and Playwright. Signs with a throwaway key when no key is set |
| `CRON_SECRET` | for scheduled jobs | (secret, ≥ 16 characters) | Vercel Cron sends it as `Authorization: Bearer …` to the paths in `vercel.json` (Step 3.4). Without it every `/api/cron/*` call is refused. One per environment |
| `CLOUDINARY_USAGE_CLOUD_NAME` | no (all three or none) | `klecx-preview` | Cloudinary cloud whose usage the daily job reads (Step 3.4) |
| `CLOUDINARY_USAGE_API_KEY` | with the cloud name | (key) | A **separate** Cloudinary API key used only to read usage — never Klecx's upload key |
| `CLOUDINARY_USAGE_API_SECRET` | with the cloud name | (secret) | That key's secret |

## Connecting to Klecx

The backoffice never reads Klecx's database: every Klecx screen calls Klecx's admin API (`/api/v1/admin/*`) through `server/klecx/client.ts`, with a token signed for that one request (guide A2; Klecx's side is `docs/admin-api.md` there). **Admin → Connection** (`settings.manage`) makes one such call and shows the result.

For each environment (local, preview, production), once:

1. In the **Klecx** repository: `node scripts/generate-signing-key.mjs <local|preview|production>`. It prints three lines. Don't paste them anywhere but the settings below.
2. **Backoffice** settings (Vercel → klecx-backoffice → Settings → Environment Variables; for preview choose **Preview** and the branch **`dev`**; locally `.env.local`): `BACKOFFICE_SIGNING_KEY`, `BACKOFFICE_KEY_ID`, plus `KLECX_API_URL` and `KLECX_AUDIENCE` (`http://localhost:3000` + `klecx-local`, `https://dev.klecx.com` + `klecx-preview`, `https://klecx.com` + `klecx-production`).
3. **Klecx** settings (same environment and branch scope): `BACKOFFICE_PUBLIC_KEYS` (the printed array) and `BACKOFFICE_AUDIENCE` (the same audience).
4. Redeploy both, open Admin → Connection: it should say **Connected**, show Klecx's commit and a passing contract check.

If Klecx's deployment has Vercel's deployment protection on, also set `KLECX_PROTECTION_BYPASS` (Klecx project → Settings → Deployment Protection → Protection Bypass for Automation). Key rotation: Klecx's `docs/admin-api.md`, "Keys".

**Calling a new Klecx route** (later steps): add it to `KLECX_ROUTES` (`lib/klecx/routes.ts`) with its permission, its answer's schema to `lib/schemas/klecx/`, and a behaviour to the fake if tests need one; then call `klecx.get(path, schema)` or `klecx.post|put|patch(path, body, schema, { idempotencyKey, reason, audit })` from a service that has checked the permission. The contract test (`__tests__/klecx-contract.test.ts`) runs against `lib/klecx/recorded-meta.json`; re-record it when Klecx's admin routes change (instructions in the test).

**Optional CI check against preview's live `meta`** (job `klecx-contract` in `.github/workflows/ci.yml`, off by default): GitHub → the repository → Settings → Secrets and variables → Actions → add the secrets `PREVIEW_BACKOFFICE_SIGNING_KEY` and `PREVIEW_BACKOFFICE_KEY_ID` (the preview key pair's private half and id; optionally `PREVIEW_KLECX_PROTECTION_BYPASS`), then the variable `KLECX_CONTRACT_LIVE` = `true` (and `KLECX_CONTRACT_API_URL` if preview isn't `https://dev.klecx.com`).

## Environments

| Backoffice | Branch | Address | Manages Klecx at |
|---|---|---|---|
| local | any | `http://localhost:3200` | `http://localhost:3000` |
| preview | `dev` | `https://backoffice-dev.klecx.com` | `https://dev.klecx.com` |
| production | `main` | `https://backoffice.klecx.com` | `https://klecx.com` |

Each environment has its own database and (from Step 2.1) its own signing key. Both deployments stay behind Vercel's deployment protection until launch (Step 7.3). Every response carries `X-Robots-Tag: noindex` and `robots.txt` disallows everything. In Vercel, the Preview values (database, secrets) apply to every preview branch; only `dev` migrates the preview database.
