# CLAUDE.md — Klecx Backoffice

Context for Claude Code sessions in this repository. Read this first, then the guide.

## What this is

**Klecx Backoffice** is the internal admin app for **Klecx** (the AI workspace app in `vyraxity/klecx`). It lets Vyraxity staff manage accounts, billing, credits, support, feature switches and background jobs without database edits, and shows **cost against revenue**, including each AI call's estimated provider cost, **without exposing what people wrote**. **Klecx and Klecx Backoffice are products of Vyraxity, Lagos, Nigeria.**

- **The plan:** `Klecx_Backoffice_Implementation_Guide.md` (this repository). Part A = architecture and rules (read it before any step), Part B = the steps, Part C = which `ADMIN_CONSOLE.md` entry each step covers, Part D = open decisions.
- **Where the needs come from:** `ADMIN_CONSOLE.md` in `vyraxity/klecx` (entries §1–§25 as of 2026-11-30). New entries keep being added there by Klecx steps; when one appears, add it to the guide (a step, or an existing step's scope) and to Part C.
- **Klecx's own context** is its `CLAUDE.md`. Read the parts that matter for a [K] step (rules, key decisions, commands, how to run its checks in a cloud session).

## Progress (update in every PR)

- **Guide written:** 2026-11-30 (version 1.1: owner's answers to Part D, Admin role, four eyes, per-step repositories).
- **Done:** Step 1.1 (repository scaffold, 2026-11-30, branch `step/1-1-repository-scaffold`).
- **Next:** Step **1.2** (backoffice database and admin sign-in). Step **3.1** (Klecx-only: provider price book and per-call cost records) can be done at any time and should go in **before Klecx's production launch**: AI calls made before it can only be estimated from `generations`, whose rows are deleted with their workspace.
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

Node 22 (`.nvmrc`). `APP_ENV` and `APP_URL` must be set (`.env.local`, or exported: `APP_ENV=local APP_URL=http://localhost:3200`) for `build` and `verify`. The dev server runs on port **3200** (Klecx uses 3000).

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

`verify` (`scripts/verify.sh`) runs what CI runs: migrations once `prisma/schema.prisma` exists (Step 1.2), lint, typecheck, tests, build, audit. CI also runs Gitleaks; in a cloud session, run it on the branch's commits: `go install github.com/zricethezav/gitleaks/v8@v8.28.0` (into the scratchpad), then `gitleaks git --log-opts="origin/dev..HEAD" .`. Tests live in `__tests__/` as `step-<phase>-<n>-<name>.test.ts(x)`; server code by default, components add `/** @jest-environment jsdom */`.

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

(Guide Part D lists the owner's answers of 2026-11-30; no decision is open.)
