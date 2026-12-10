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

After that, staff come only from invitations: **Admins → Invite an admin** (email + roles + a reason). On an invited person's page, **Resend the invitation email** sends a new link with the same expiry (the old one stops working) while the invitation is valid; once it has expired unaccepted, **Renew the invitation** sends a new link valid 48 hours. Roles are sets of permissions (`lib/permissions/catalog.ts`, the contract with Klecx): seven built-in roles and custom ones made in **Roles**. High-impact actions (managing admins and roles, deciding approvals, transferring ownership) ask for a fresh authenticator code, remembered for 5 minutes. Every change is in **Audit log** (append-only, CSV export). **Approvals** holds four-eyes requests. The Owner role moves only by transfer (the Owner offers it from an Admin's page; the Admin accepts on the Admins page).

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
| `scripts/` | `bootstrap-owner.mjs`, `migrate-on-build.mjs`, `verify.sh` |
| `lib/` | Isomorphic code: `schemas/`, `permissions/`, `format/`, `security/` |
| `components/` | UI (`components/ui/` = shadcn/ui) |
| `proxy.ts` | Security headers and the per-request Content-Security-Policy nonce |
| `__tests__/`, `e2e/` | Jest tests (`step-<phase>-<n>-<name>.test.ts`), Playwright journeys |

## Environment variables

Validated at start by `server/env.ts`: a missing or wrong value stops the app with a message naming it. A step that adds, renames or removes a variable updates `server/env.ts`, `.env.example` (placeholder only) and this table in the same PR. **Never commit real values**: they go in `.env.local` (not committed) and in Vercel's environment settings.

| Variable | Required | Example | Meaning |
|---|---|---|---|
| `APP_ENV` | yes | `local` | `local`, `preview` or `production`. Sets the environment badge (LOCAL grey, PREVIEW amber, PRODUCTION red) and, from Step 2.2, which Klecx it may talk to |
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

## Environments

| Backoffice | Branch | Address | Manages Klecx at |
|---|---|---|---|
| local | any | `http://localhost:3200` | `http://localhost:3000` |
| preview | `dev` | `https://backoffice-dev.klecx.com` | `https://dev.klecx.com` |
| production | `main` | `https://backoffice.klecx.com` | `https://klecx.com` |

Each environment has its own database and (from Step 2.1) its own signing key. Both deployments stay behind Vercel's deployment protection until launch (Step 7.3). Every response carries `X-Robots-Tag: noindex` and `robots.txt` disallows everything. In Vercel, the Preview values (database, secrets) apply to every preview branch; only `dev` migrates the preview database.
