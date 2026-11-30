# Klecx Backoffice

The internal admin app for [Klecx](https://github.com/vyraxity/klecx), by Vyraxity (Lagos, Nigeria). Staff use it to manage accounts, billing, credits, support requests, feature switches and background jobs without editing the database, and to track Klecx's costs against its revenue, without ever seeing what people wrote.

- **Plan:** [`Klecx_Backoffice_Implementation_Guide.md`](./Klecx_Backoffice_Implementation_Guide.md) (Part A = architecture and rules, Part B = the steps).
- **Context for Claude Code sessions, progress and decisions:** [`CLAUDE.md`](./CLAUDE.md).
- **Branches:** `dev` (default, deploys the preview) and `main` (deploys production). Create branches from the latest `dev`; the owner merges.

The backoffice is a separate Next.js app with its own database. It never connects to Klecx's database: everything about Klecx goes through Klecx's admin API (`/api/v1/admin/*`) with a signed admin token (guide A2, from Step 2.1).

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 4, shadcn/ui, zod 4, pino. Coming in later steps: Prisma 7 + PostgreSQL and Better Auth (1.2), TanStack Query (1.4), `jose` (2.2), Recharts (3.3), Playwright (end-to-end journeys against a fake Klecx API). English only.

## Run it locally

Needs Node 22 (`.nvmrc`).

```bash
npm ci
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

Open <http://localhost:3200> (Klecx itself runs on port 3000). The page shows a grey **LOCAL** badge.

## Checks

| Command | What it does |
|---|---|
| `npm run lint` | ESLint (Next.js rules; `console.log` is refused in app code: use `log` from `server/log.ts`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test -- --ci` | Jest (`__tests__/`) |
| `npm run build` | Production build (needs `APP_ENV` and `APP_URL`) |
| `npm run check:audit` | `npm audit --omit=dev --audit-level=high` |
| `npm run verify` | All of the above, in CI's order (plus migrations once the database exists, Step 1.2) |

CI (`.github/workflows/ci.yml`) runs the same checks and Gitleaks on every push and pull request into `dev` and `main`.

## Layout

| Path | What goes there |
|---|---|
| `app/(auth)/` | Sign-in, invitation, two-factor (Step 1.2) |
| `app/(console)/` | Signed-in screens |
| `app/api/` | The backoffice's own API for its client components |
| `server/` | Server only (`import "server-only"`): `env.ts`, `log.ts`, `db/`, `auth/`, `authz/`, `klecx/` (the Klecx API client), `services/` |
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
| `LOG_LEVEL` | no | `info` | `fatal` … `trace` or `silent` (default `info`; `silent` under Jest) |

## Environments

| Backoffice | Branch | Address | Manages Klecx at |
|---|---|---|---|
| local | any | `http://localhost:3200` | `http://localhost:3000` |
| preview | `dev` | `https://backoffice-dev.klecx.com` | `https://dev.klecx.com` |
| production | `main` | `https://backoffice.klecx.com` | `https://klecx.com` |

Each environment has its own database and (from Step 2.1) its own signing key. Both deployments stay behind Vercel's deployment protection until launch (Step 7.3). Every response carries `X-Robots-Tag: noindex` and `robots.txt` disallows everything.
