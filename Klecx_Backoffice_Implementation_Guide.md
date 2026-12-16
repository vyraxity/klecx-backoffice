# Klecx Backoffice — Implementation Guide

**Version 1.1 · 2026-11-30 · Vyraxity, Lagos, Nigeria**

Klecx Backoffice is the internal admin app for **Klecx** (`vyraxity/klecx`). It lets Vyraxity staff manage accounts, billing and credits, support requests, feature switches and background jobs **without editing the database by hand**, and it shows **what Klecx costs to run against what it earns**, down to each AI call's estimated provider cost, without exposing what people wrote.

This guide is built from `ADMIN_CONSOLE.md` in the Klecx repository (entries §1–§25, as of 2026-11-30) plus the owner's extra requirements of 2026-11-30:

1. **Cost and usage tracking**: for every AI call, what the provider charges and what Klecx charges; estimated from the provider's prices per token (and per search, per second of audio, per image); plus the other ways costs can be estimated (vendor invoices, storage, email, payment fees).
2. **Privacy**: admins don't need the content of anyone's AI usage, and must not see it.
3. **Roles and permissions** for different admins.
4. **Simple now, scalable later.**

Every step starts with **Where the work happens**: which repository (or both), the branch name and what changes in each, so a new session knows where to work.

Each step below is **one PR**. A step marked **[K]** is a PR in `vyraxity/klecx`, **[B]** a PR in `vyraxity/klecx-backoffice`, **[K+B]** one PR in each (Klecx first, then the backoffice). Implement **only** the step you were asked for. Follow its _Why / Klecx / Backoffice / Schema / Env / Tests / Done when_ fields. If the live code disagrees with this guide (paths, names), follow the code's intent and say so in the PR.

---

## Contents

- Part A — Architecture and rules
  - A1. The shape of the system
  - A2. How the backoffice talks to Klecx
  - A3. Admin accounts, roles and permissions
  - A4. Privacy: what the backoffice never sees
  - A5. Cost model: how every number is computed
  - A6. Stack, environments, branches
  - A7. Rules for every change
- Part B — Steps
  - Phase 1 — Foundations (backoffice only)
  - Phase 2 — The bridge to Klecx
  - Phase 3 — Cost and usage tracking
  - Phase 4 — People and support
  - Phase 5 — Billing and credits
  - Phase 6 — Operations
  - Phase 7 — Hardening and launch
- Part C — Traceability (`ADMIN_CONSOLE.md` § → step)
- Part D — Decisions

**Minimum first release** (what "not overly complex for now" means): Steps 1.1–1.4, 2.1–2.2, 3.1–3.3, 4.1–4.2, 5.1–5.3, 6.1 and 7.1. Everything else is additive and can follow in any order the owner prefers.

**Do Step 3.1 early.** It is a Klecx-only change that starts recording each AI call's cost in a permanent table. Calls made before it exists can only be estimated from `generations`, and those rows are **deleted** when a workspace is purged (30 days after deletion), so the history is lost. Step 3.1 doesn't depend on the backoffice and can be done before Phase 1, ideally before Klecx's production launch.

---

# Part A — Architecture and rules

## A1. The shape of the system

```
 Admin's browser
      │  (backoffice session cookie, 2FA required)
      ▼
┌──────────────────────────────┐        signed, short-lived admin token
│ Klecx Backoffice (Next.js)   │ ─────────────────────────────────────────┐
│  • admin sign-in, 2FA        │                                          ▼
│  • roles & permissions       │                          ┌───────────────────────────────┐
│  • screens, charts           │                          │ Klecx (Next.js)               │
│  • its own audit log         │                          │  /api/v1/admin/*              │
│  • notes, cost entries,      │                          │  • verifies the token         │
│    settings                  │                          │  • checks the permission      │
└──────────────┬───────────────┘                          │  • runs the existing services │
               │                                          │  • writes audit_logs          │
               ▼                                          └──────────────┬────────────────┘
   Backoffice database (Postgres)                                        ▼
   admins, roles, sessions, admin audit,                      Klecx database (Postgres)
   notes, cost entries, settings                              users, billing, credits, …
```

- **Two apps, two databases, nothing synced.** There are two `DATABASE_URL`s, but they hold **different things**, so nothing is copied between them and nothing can be duplicated or missed:
  - **Klecx's database** (unchanged) is the **only** home of Klecx data: users, subscriptions, credits, workspaces, tickets, jobs, costs. The backoffice reads and changes it **only by calling Klecx's admin API**, which runs on Klecx and uses Klecx's own database connection. When an admin suspends someone, the backoffice sends a request, Klecx changes its own row, and the backoffice shows Klecx's answer. Every screen asks Klecx at the moment it's opened; the backoffice keeps no copy.
  - **The backoffice's database** holds **only what exists for admins**: admin accounts and their passwords/two-factor, roles and permissions, admin sessions, the backoffice audit log, approval requests (four eyes), internal notes about people, vendor invoices and cost settings. Klecx never reads it. It refers to Klecx people only by their Klecx user id.
  - **Why not one shared database for the admin tables too?** Admin accounts and staff notes would then sit next to customer data, every Klecx migration would have to care about admin tables (and the reverse), and a bug or leak in either app would reach both. Separate databases keep the admin side's accounts out of Klecx's backups, exports and account-deletion code. On Prisma Postgres it is just one more database in the same project.
- **Klecx stays the only place its business rules live.** Every read or change of Klecx data goes through Klecx's **admin API** (`/api/v1/admin/*`), which calls the same services the app uses (`adjust()`, `suspendUser()`, `cancelSubscription()`, the billing state machine…). This answers the open question in `ADMIN_CONSOLE.md` ("admin API routes vs direct database"): **admin API routes**, as it recommended. Rules are written once, and Klecx can enforce privacy (A4) in one place.
- **Why not one app with an `/admin` section?** A separate app keeps admin code, admin sessions and admin dependencies out of the customer-facing bundle and attack surface, can sit behind its own domain and deployment protection, and can grow (more staff, more tools) without touching Klecx's release cycle.
- **Scaling later.** If heavy analytics ever make API reads slow, add a **read replica** with a restricted database role and SQL views that expose only non-content columns, and point the cost dashboards at it. Not needed at launch: cost numbers come from pre-aggregated daily rows (Step 3.2).

## A2. How the backoffice talks to Klecx

**Authentication between the apps: a signed admin token per request.**

- The backoffice holds an **Ed25519 private key** (`BACKOFFICE_SIGNING_KEY`, a JWK). Klecx holds only the **public key(s)** (`BACKOFFICE_PUBLIC_KEYS`, a JSON array of JWKs with `kid`). Asymmetric keys mean a leak of Klecx's environment can't be used to forge admin calls.
- For **every** call, the backoffice signs a JWT (library: `jose`) valid **60 seconds** with:
  - `iss` = `klecx-backoffice`, `aud` = the Klecx environment (`KLECX_AUDIENCE`: `klecx-local` | `klecx-preview` | `klecx-production`), so a preview token is refused by production;
  - `sub` = the admin's backoffice id, `email` = the admin's email (for Klecx's audit log), `perms` = the admin's **current** permission list (computed from their roles at that moment, so removing a role takes effect at once);
  - `jti` = random id (Klecx stores it in Redis for 120 s and refuses a replay);
  - `htm` / `htu` = HTTP method and path (+ query), and for writes `bh` = SHA-256 of the body, so a token can't be reused for another request;
  - `reason` (optional) for actions that need one; `rid` = the backoffice request id (both apps log it, so one action can be followed across both logs).
- Sent as `Authorization: Backoffice <jwt>`. Klecx's `route()` gets an option `admin: "<permission>"`: it verifies signature, `kid`, `aud`, expiry (±30 s clock skew), `jti`, `htm`/`htu`/`bh`, and that `perms` contains the route's permission. Otherwise 401 `admin_token_invalid` or 403 `admin_permission_missing`. Admin routes accept **only** this token (no cookies), so the browser origin check doesn't apply and CSRF isn't possible.
- **The backoffice enforces permissions first** (screens, buttons, its own API), **Klecx enforces them again** (defence in depth: a bug in one app isn't enough).
- **Writes carry an `Idempotency-Key`** (the backoffice generates one per form submission) so a double click never adds credits twice. Klecx's services already use idempotency keys (`adjust()`, the ledger).
- **Key rotation:** add the new public key to `BACKOFFICE_PUBLIC_KEYS`, deploy Klecx, switch `BACKOFFICE_SIGNING_KEY` + `BACKOFFICE_KEY_ID` in the backoffice, deploy, remove the old public key. A script (`scripts/generate-signing-key.mjs`, Step 2.1) prints a new key pair; the private key never goes into git or chat.
- **The existing admin routes** (`/api/v1/admin/*`, cookie session + `User.role = ADMIN`) move to the token in Step 2.1. The cookie path stays only in local development until Step 7.2 removes it.

**Audit on both sides.**

- **Backoffice:** `admin_audit_log` records every action and every sensitive read (who, permission used, target, reason, request id, result).
- **Klecx:** `audit_logs` gets the same action (it is the person's account history, shown to support and kept after account deletion). Today `audit_logs.user_id` must be a Klecx user. Step 2.1 adds `actor_type` (`USER` | `ADMIN` | `SYSTEM`), `admin_id` and `admin_email`, and makes `user_id` nullable (it stays the actor for `USER` rows; for an admin action the person acted on goes in `target_id`, as today).

## A3. Admin accounts, roles and permissions

**Admin accounts** live in the backoffice database, separate from Klecx accounts.

- **Invite-only.** No public sign-up. An owner invites by email; the link (valid 48 h) sets a password and then **requires two-factor (TOTP)** before anything else is reachable. Passkeys can be added later.
- Sign-in: email + password + TOTP; a device can be remembered for 7 days from the code (owner, 2026-12-16: the password is still asked, step-up still needs a fresh code). Sessions: **8 hours** maximum, **30 minutes** idle. "Sign out everywhere" on the admin's own page; owners can end any admin's sessions.
- **Step-up**: destructive or high-impact actions ask for a fresh TOTP code (within the last 5 minutes): erase an account now, change an email, reset two-factor, approving a four-eyes request, pausing `ai` or `signups`, managing admins and roles.
- An admin can be **disabled** (sign-in refused, sessions ended) but never deleted (the audit log keeps their name).
- **Exactly one Owner** (owner decided 2026-11-30). The Owner role can't be given through role assignment; it moves only by **ownership transfer**: the Owner picks an active member with the Admin role, confirms with step-up, the recipient accepts with their own step-up, and the previous Owner becomes an Admin. Nobody can disable, remove or demote the Owner. If the Owner is permanently unreachable, recovery is a documented server-side script run by the person with access to the production environment (Step 7.3 runbook), never a button.
- **Admins (the role)** stand in for the Owner when the Owner isn't available: they can do everything the Owner can **except** anything that affects the Owner (disable, end the Owner's sessions, change the Owner's roles, reset the Owner's two-factor) and transferring ownership. There can be several Admins. The Owner can add and remove Admins; an Admin can add and remove other staff, including other Admins, but not the Owner.
- A brute-force limit on sign-in (per IP and per email) and an email to the admin on every new sign-in.

**Permissions** are strings `<area>.<action>`, listed once in code (`lib/permissions/catalog.ts` in the backoffice). Klecx's admin routes name the same strings. A contract test (Step 2.2) fails if Klecx asks for a permission the catalog doesn't have.

| Permission | Allows |
|---|---|
| `admins.read` | See admins, roles and the backoffice audit log |
| `admins.manage` | Invite/disable admins, assign roles, create/edit custom roles (step-up). Never applies to the Owner |
| `ownership.transfer` | Transfer the Owner role (Owner only, built in; can't be granted to another role) |
| `approvals.decide` | Approve or refuse four-eyes requests (credit adjustments over the threshold, IP reveals). Never one's own request |
| `users.read` | Search accounts and open the account page **without** personal details (ids, plan, status, dates, counts) |
| `users.pii` | See name, email, username, sign-in providers. Without it, emails show as `j•••@g•••.com` |
| `users.ip.request` | Ask to see a person's sign-in IP addresses (needs an approval, see "Four eyes") |
| `users.moderate` | Suspend/unsuspend accounts, freeze/unfreeze credits |
| `users.security` | Reset two-factor, end sessions, remove a sign-in method, change the email, send a set-password link (step-up) |
| `users.profile` | Reset the username-change limit, rename a username |
| `users.deletion` | See deleted accounts; restore an account on the person's behalf |
| `users.erase` | Erase a deleted account now (step-up) |
| `exports.manage` | See a person's data exports, re-run a failed one, allow an extra one |
| `support.read` | Read support tickets and their screenshots |
| `support.manage` | Change ticket status, add internal notes |
| `collaborators.manage` | See and extend collaborator-limit grace periods, restore suspended members |
| `signups.manage` | Edit the blocked sign-up email domains |
| `billing.read` | See subscriptions, checkouts, billing events, refund eligibility, drift |
| `billing.manage` | Cancel or change a subscription, clear a dispute, re-sync from Creem, re-run a billing event |
| `credits.read` | See balances, grants and the credit history |
| `credits.adjust` | Add or remove credits (within the role's limit; above it, a four-eyes approval) |
| `costs.read` | See cost and revenue **aggregates** (per day, kind, model, plan) |
| `costs.accounts` | See cost **per account** (top accounts, a person's costs). Emails still need `users.pii` |
| `costs.manage` | Enter vendor invoices and fixed costs, edit fee rates, budgets and cost alert thresholds |
| `metrics.read` | Product and reliability metrics |
| `alerts.read` / `alerts.manage` | See alerts / acknowledge them and edit thresholds |
| `features.read` / `features.manage` | See / pause and resume feature switches (pausing `ai` or `signups` needs step-up) |
| `jobs.read` / `jobs.run` | See background job runs / run a job now |
| `speech.manage` | Search and delete read-aloud cache entries |
| `settings.manage` | Backoffice settings (environment links, retention) |

**Built-in roles** (seeded; the Owner and Admins can create custom roles from the same permissions in Step 1.3):

| Role | Permissions | Credit adjustment limit (without approval) |
|---|---|---|
| **Owner** (exactly one) | all | 5,000 per adjustment |
| **Admin** (any number) | all except `ownership.transfer`, and never on the Owner's account | 5,000 per adjustment |
| **Support** | `users.read`, `users.pii`, `users.profile`, `users.security`, `users.deletion`, `exports.manage`, `support.*`, `collaborators.manage`, `billing.read`, `credits.read`, `credits.adjust`, `features.read` | 500 credits per adjustment, 2,000 per day |
| **Billing** | `users.read`, `users.pii`, `billing.*`, `credits.*`, `costs.read`, `costs.accounts`, `support.read` | 5,000 per adjustment |
| **Trust & Safety** | `users.read`, `users.pii`, `users.moderate`, `signups.manage`, `support.read`, `costs.accounts`, `features.read` | — |
| **Operations** | `users.read`, `metrics.read`, `alerts.*`, `features.*`, `jobs.*`, `speech.manage`, `costs.read` | — |
| **Finance (read-only)** | `costs.read`, `costs.accounts`, `costs.manage`, `metrics.read`, `billing.read` | — |

A staff member can have several roles; their permissions are the union, and their credit limit is the highest of their roles' limits.

**Four eyes** (owner decided 2026-11-30): some actions need a **second person** to approve them before they run. The request and the approval are separate records in the backoffice (`approval_requests`, Step 1.3).

| Action | Who can approve | After approval |
|---|---|---|
| Credit adjustment above the requester's role limit (including every adjustment over 5,000 credits, whoever asks) | another staff member with `approvals.decide` and `credits.adjust` | the requester (or the approver) presses **Run**; it runs once, within 24 h |
| Revealing a person's sign-in IP addresses | the Owner or an Admin (not the requester) | the requester sees that person's IPs for **1 hour** |

- A request states the target, the exact change and a reason. The approver sees the person's summary and can approve or refuse with a note. Requests expire after 24 hours unapproved.
- Nobody approves their own request, including the Owner. With a very small team the Owner and one Admin approve each other.
- Klecx checks it too: the signed token for an approved action carries `approvalId` and the approved values (e.g. `delta`); Klecx refuses a credit adjustment above the token's limit without them and records the approval id in `audit_logs`.

**IP addresses** (owner decided 2026-11-30): Klecx stores each session's IP address and browser (Better Auth's `sessions`). They are **never** in a response by default. `GET /api/v1/admin/users/:id/sign-in-ips` needs a token carrying `users.ip` **for that user id** (claim `ipSubject`), which the backoffice adds only while an approved, unexpired reveal exists for that person. Every reveal is in both audit logs. Typical reasons: account-takeover checks, abuse and fraud reports, a dispute where Creem asks for it.

## A4. Privacy: what the backoffice never sees

Admins manage **accounts and money**, not content. Klecx's admin API is the gate: its response shapes (DTOs, `lib/schemas/admin/*` in Klecx) are **allow-lists**, and a test fails if an admin response contains a forbidden key.

**Never returned to the backoffice:**

- prompts, AI answers, response versions and edits, Ask threads, comments, Klecx notes, documents and their revisions, file contents, transcriptions, read-aloud text;
- workspace and project **titles**, share-link tokens, invitation tokens, restore tokens, session tokens, two-factor secrets and backup codes, password hashes;
- per-call details of AI usage. The backoffice sees **costs and counts aggregated** per day, kind, model and plan, and per account (Step 3.2). It does **not** get a list of a person's individual AI calls. A call's id appears only when an admin needs it to trace a specific billing problem (a credit-history line, which Klecx already shows the person).

**Returned only with a permission:** name, email, username, sign-in provider names (`users.pii`); billing event payloads (`billing.read`: they hold billing data, not content); support tickets and screenshots (`support.read`: the person wrote these **to support**).

**In the backoffice database:** no copies of Klecx customer data. It stores Klecx **user ids** (in the audit log, internal notes, credit-adjustment requests) and admin-written text. TanStack Query caches responses **in memory only** (no `localStorage`, no persisted cache). Internal notes about a person are erased when Klecx erases that account (Step 4.4).

**Logs:** both apps follow Klecx's rule 11 (no secrets, prompts, responses or file contents in logs). Backoffice logs carry admin id, permission, target id and request id.

## A5. Cost model: how every number is computed

All amounts are stored in **micro-USD** (integer, 1 USD = 1,000,000), so sums never drift. Days and months are UTC.

**1. Provider cost of one AI call** (`providerCostMicroUsd`), computed by Klecx **when the call finishes**, from the usage the provider reported and a **provider price book** with effective dates (Step 3.1):

```
text / Ask / queue / review / title:
    (inputTokens − audioTokens) × textIn
  + audioTokens × audioIn
  + (outputTokens + thoughtTokens) × out
  + searchQueries × perSearchQuery                     ($14 / 1,000 queries)
  + searchInputTokens × economyIn + searchOutputTokens × economyOut
voice input (TRANSCRIPTION): the same, audio tokens at audioIn
read-aloud (SPEECH):   audioSeconds × perAudioSecond + ceil(chars / 4) × ttsTextIn
image (IMAGE):         images × perImage (only when an image was produced)
```

Prices are **per 1M tokens** unless stated. The price used is the one in force at the call's start time. The record keeps the **price book version**, so a later price change never rewrites history.

> **Why a separate provider price book.** Klecx charges Standard Reasoning at $1.50 / $7.50 on purpose (owner, 2026-11-24): the provider's price becomes that on 1 Jan 2027, and charging it from the start avoids a price change weeks after launch. **That pricing doesn't change.** But `server/monitoring/costs.ts` today computes "provider cost" from the same charge prices, so until 31 Dec 2026 the metrics show Standard Reasoning's provider cost at $1.50 / $7.50 instead of the $0.75 / $3.75 actually billed. The effect is small and short (at most the weeks between launch and 1 Jan 2027), but the next price change could go either way (a cut, a new model, a promotional price), and the cost dashboards must show what the provider really bills. So the provider's prices get their own dated list, and the charge prices stay in the catalog where they are.

**2. What Klecx charges for that call**, in three views:

| Name | Formula | Meaning |
|---|---|---|
| `creditsCharged` | the call's net credits (RESERVE + SETTLE + RELEASE ledger rows; `generations.charged_credits`) | what the payer's balance lost |
| `listValueMicroUsd` | `creditsCharged × CREDIT_USD` (0.002 USD) | the price list's value of those credits |
| `realizedValueMicroUsd` | `creditsCharged × payer's USD per credit` | what the payer actually paid for those credits |

**Payer's USD per credit** = the plan's price ÷ its monthly credits, at the time of the call (monthly: `priceMonthly ÷ credits`; yearly: `priceYearly ÷ 12 ÷ credits`; e.g. Lite monthly 4.99 ÷ 800 = $0.00624). **Free** allowances and admin-granted credits are worth **$0**. A call on Free therefore has a realized value of 0: its whole provider cost is acquisition cost. Top-up packs don't exist yet (`OPEN_DECISIONS.md` §8). When they do, their credits get their own value.

**3. Margins**

- **Call margin** = `realizedValue − providerCost` (and the list margin = `listValue − providerCost`, which shows whether the credit price list covers provider prices).
- **Search free tier:** the provider gives 5,000 grounded requests a month free, account-wide. Per call, search cost is counted **without** the free tier (worst case). The monthly views also show "after free tier" (the month's first 5,000 requests at $0).

**4. Cash and the whole business (monthly P&L)**

```
Gross revenue      = Σ subscription.paid amounts                 (from billing_events, USD)
− Refunds          = Σ refund.created amounts
− Payment fees     = Creem's fee: 3.9 % + $0.40 per payment (Creem's pricing, owner 2026-11-30), or the real fee when the payload/payout report gives it
= Net revenue
− AI provider cost = Σ providerCost (estimated)  × calibration factor (see 5)
− Other vendors    = storage, email, database, hosting, monitoring, Redis, domains (invoices or estimates)
= Contribution
```

Taxes: Creem is the merchant of record and handles sales tax/VAT. Step 3.2 checks whether `amountPaid` includes tax and records the answer. If it does, the tax part is taken off before "gross revenue".

**Unused credits ("breakage")** = revenue of a period − realized value consumed in it. This shows how much of what people paid for was not used.

**5. Calibrating estimates against invoices.** Estimates can be off (token counting, free tiers, price changes we missed). Each month, an admin with `costs.manage` enters the real invoice of each vendor (Step 3.4). The backoffice shows **estimated vs invoiced** and a **calibration factor** (invoice ÷ estimate) per vendor. It can apply the latest factor to the current month's estimate, shown as "calibrated estimate", never silently.

**6. Other costs that can be estimated**

| Vendor | How it's estimated before the invoice arrives |
|---|---|
| AI provider | per call, as above |
| Storage (Cloudinary) | Cloudinary's Admin API usage endpoint (credits, storage, bandwidth, transformations), read daily. Fallback: stored bytes from Klecx (attachments, read-aloud cache, exports, support screenshots) × configured $/GB |
| Email (Resend) | emails sent (notifications, auth emails) per month vs the plan's quota. Mostly a fixed monthly plan |
| Database, hosting, Redis, monitoring, domains | fixed monthly amounts entered once (recurring entries), replaced by invoices |
| Payment fees (Creem) | 3.9 % + $0.40 per payment (the configured default, editable with a start month if Creem changes it), replaced by the real fee when the payload or payout report gives it |

## A6. Stack, environments, branches

**Stack** (same as Klecx where possible, so the same people can work on both):

- Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 4, shadcn/ui, TanStack Query, zod 4.
- Prisma 7 + PostgreSQL (the backoffice's own database).
- Better Auth (email + password, `twoFactor` plugin, no social sign-in, sign-up disabled; invitations via a backoffice service).
- `jose` (sign admin tokens), Resend (admin invitations and sign-in alerts), Upstash Redis (sign-in rate limits), pino logs, Sentry (optional, off until a DSN is set).
- Charts: **Recharts** (an internal tool with many charts; Klecx hand-draws its few charts to keep its customer bundle small, which doesn't matter here). Use one categorical palette and a table view for every chart.
- Tests: Jest (+ Testing Library) for services and components, Playwright for a few journeys against a **fake Klecx API** (`server/klecx/fake.ts`, enabled only in test mode).
- **English only.** An internal tool; no next-intl. Keep user-visible strings in components (no translation files). Dates and numbers formatted with `Intl` in the admin's time zone, with UTC shown on hover.
- Node: same major as Klecx (`.nvmrc` = 22).

**Environments** (each backoffice environment talks to **its matching** Klecx environment only):

| Backoffice | URL (suggested) | Branch | Klecx it manages | `KLECX_AUDIENCE` |
|---|---|---|---|---|
| local | `http://localhost:3200` | any | `http://localhost:3000` | `klecx-local` |
| preview | `backoffice-dev.klecx.com` | `dev` | `dev.klecx.com` | `klecx-preview` |
| production | `backoffice.klecx.com` | `main` | `klecx.com` | `klecx-production` |

- Its **own Vercel project** (`klecx-backoffice`), its own database per environment (preview and production never share one), Vercel deployment protection on both until Step 7.3, `X-Robots-Tag: noindex` and a `robots.txt` that disallows everything.
- A coloured **environment badge** in the top bar on every page (LOCAL grey, PREVIEW amber, PRODUCTION red), so nobody suspends a real person while thinking they're on preview.
- Vercel preview deployments of **other** branches (unmerged PRs) get no signing key, so they can't reach any Klecx. Only `dev` (preview) and `main` (production) have keys.

**Branches** (owner's rules, 2026-11-30):

- `dev` is the default branch and deploys the preview. `main` deploys production. **Never push to `dev` or `main`; the owner merges.**
- New branches come from the latest `origin/dev`: `step/<phase>-<n>-<short-title>` (e.g. `step/1-2-admin-auth`), `fix/<short-title>` for fixes. For a **[K]** step, the Klecx branch is `step/bo-<phase>-<n>-<short-title>` (e.g. `step/bo-2-1-admin-api-auth`), from Klecx's `origin/dev`, following Klecx's own `CLAUDE.md`.
- A **[K+B]** step: open the Klecx PR first. The backoffice PR can be reviewed in parallel but is merged after the Klecx one is on `dev`.

## A7. Rules for every change

1. **Permissions on every screen, server action and API route of the backoffice** (`requirePermission()`), and on every Klecx admin route (`route({ admin: … })`). A test lists every route and fails when one has no permission.
2. **The backoffice never touches Klecx's database.** Everything goes through `/api/v1/admin/*`.
3. **Klecx admin routes reuse Klecx services.** No business rule written twice. If a service is missing, add it in Klecx (with its own tests) and call it from the route.
4. **Privacy allow-lists** (A4): new admin response fields are added deliberately to the DTO; the forbidden-key test covers every admin route.
5. **Every write is audited on both sides**, with a **reason** (required for anything that changes a person's account, money or access) and an idempotency key.
6. **Destructive or high-impact actions** get a confirmation dialog that names the target and the effect, and step-up where A3 says so.
7. **No secrets in git, chat or logs.** `.env.example` holds placeholders only. Both repositories are or may become public: never commit real values.
8. **Tests ship with the feature:** for each [K] route, a service test, a "no token / wrong permission / wrong audience → refused" test and the forbidden-key test; for each [B] screen, a permission test (an admin without the permission can't see or call it).
9. **Admin-console needs found in Klecx** keep going into Klecx's `ADMIN_CONSOLE.md`. When a step here builds an entry, mark it there ("built in Backoffice Step x.y") in the [K] PR.
10. **Copy must be true:** a button exists only when the action works end to end.

---

# Part B — Steps

## Phase 1 — Foundations (backoffice only)

### Step 1.1 — Repository scaffold [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/1-1-repository-scaffold` from `origin/dev`: the whole step (new Next.js app, CI, docs).

**Why:** a working, deployable empty app with the checks that every later step relies on.

**Backoffice:**
- `create-next-app` (App Router, TypeScript, Tailwind 4, ESLint), then shadcn/ui, Prettier, `.editorconfig`, `.nvmrc` (22), path alias `@/`.
- Layout: `app/(auth)/` (sign-in, invitation, two-factor), `app/(console)/` (signed-in screens), `app/api/` (the backoffice's own API for client components), `server/` (server only, `import "server-only"`: `db/`, `auth/`, `authz/`, `klecx/`, `services/`, `log.ts`), `lib/` (isomorphic: `schemas/`, `permissions/`, `format/`), `components/`, `__tests__/`, `e2e/`.
- `server/env.ts`: zod-validated environment, refuses to start when a required value is missing; `APP_ENV` = `local` | `preview` | `production`.
- `server/log.ts`: pino JSON logs with the same redaction rules as Klecx (passwords, tokens, cookies, emails masked).
- Security headers in `proxy.ts`: CSP with nonce (no `unsafe-inline` scripts), `frame-ancestors 'none'`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, HSTS. `public/robots.txt` disallows everything.
- Scripts: `lint`, `typecheck`, `test`, `build`, `check:audit` (`npm audit --audit-level=high`), `verify` (all of them).
- GitHub Actions `ci.yml`: install, Postgres service, migrate, lint, typecheck, test, build, audit, Gitleaks, on pushes and PRs into `dev` and `main`. Dependabot for npm and Actions.
- `README.md`: what it is, how to run it, the environment variable table.
- `.env.example` with placeholders only.

**Env:** `APP_ENV`, `APP_URL`.

**Owner (Vercel):** create the Vercel project `klecx-backoffice` from this repository, production branch `main`; add the domains (A6); turn deployment protection on. Steps given in the PR.

**Done when:** `npm run verify` passes locally and in CI; the preview deploys an empty "Klecx Backoffice" page with the environment badge.

### Step 1.2 — Backoffice database and admin sign-in [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/1-2-admin-auth` from `origin/dev`: the whole step (backoffice database, Better Auth, invitations, bootstrap script).

**Why:** only invited admins with two-factor can get in.

**Schema (backoffice):** Better Auth's tables (`admins` as its user table, `sessions`, `accounts`, `verifications`, `two_factors`) plus:
- `admins`: `id`, `email` (unique), `name`, `status` (`INVITED` | `ACTIVE` | `DISABLED`), `twoFactorEnabled`, `lastSignInAt`, `createdAt`, `disabledAt`, `disabledById`.
- `admin_invitations`: `id`, `email`, `tokenHash`, `invitedById`, `roleIds` (the roles given on acceptance), `expiresAt`, `acceptedAt`, `revokedAt`.

**Backoffice:**
- Better Auth with email + password, `twoFactor` plugin, **sign-up disabled**, session 8 h max / 30 min idle (refresh on activity), secure cookies.
- `/sign-in` → password → TOTP code → console. An account without two-factor is sent to `/setup-two-factor` (QR + key, first code, 10 backup codes shown once) and can reach nothing else.
- `/invitation/[token]`: set name and password (breached-password check like Klecx's `pwned-passwords`), then two-factor setup.
- `scripts/bootstrap-owner.mjs --email <email>`: creates the **Owner** invitation and prints the link to the terminal. Refuses if an Owner exists. Run once per environment.
- **Sign-in is by email + password** (owner, 2026-11-30). Any email can be invited for now; a setting `ALLOWED_ADMIN_EMAIL_DOMAINS` (empty = any) is read at invitation and sign-in so that limiting staff to company addresses later is a configuration change, not a code change.
- Sign-in rate limits (per IP and per email, Upstash; in-memory in tests), new-sign-in email, generic error messages ("email or password is wrong").
- `requireAdmin()` in `server/auth/session.ts` for every console page and API route; a disabled admin's sessions are ended at once.

**Env:** `DATABASE_URL` (the backoffice's own database), `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ALLOWED_ADMIN_EMAIL_DOMAINS` (optional).

**Tests:** sign-up endpoint refused; sign-in without two-factor reaches only the setup page; an expired or used invitation is refused; a disabled admin is signed out; the bootstrap script refuses a second Owner; with `ALLOWED_ADMIN_EMAIL_DOMAINS` set, other domains are refused at invitation and sign-in.

**Done when:** on preview, the owner bootstraps their account, signs in with password + TOTP, and an invited test admin can do the same.

### Step 1.3 — Roles, permissions and admin management [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/1-3-roles-permissions` from `origin/dev`: the whole step (roles, approvals, ownership transfer, audit log, Admins/Roles/Approvals/Audit screens).

**Why:** different admins get different powers (A3).

**Schema (backoffice):**
- `roles`: `id`, `key` (unique, e.g. `owner`), `name`, `description`, `builtIn`, `permissions` (text array), `creditAdjustLimit` (nullable = none), `creditAdjustDailyLimit`, timestamps.
- `admin_roles`: `adminId`, `roleId`, `grantedById`, `grantedAt` (unique pair).
- `admin_audit_log`: `id` (uuid v7), `adminId`, `action` (e.g. `admin.invited`, `role.updated`, `user.suspended`), `permission`, `targetType`, `targetId`, `reason`, `metadata` (JSON, ids and numbers only), `requestId`, `result` (`ok` | `refused` | `error`), `ip`, `createdAt`. Indexes on `(adminId, createdAt)`, `(targetType, targetId, createdAt)`, `(action, createdAt)`. Never deleted.

**Backoffice:**
- `lib/permissions/catalog.ts`: the table in A3 as code (key, label, description, `stepUp`), `BUILT_IN_ROLES`. A seed (run by migrations' seed step and idempotent) creates or updates the built-in roles; built-in roles' permissions can't be edited, only custom ones.
- `server/authz/permissions.ts`: `getAdminPermissions(adminId)` (union of roles, read per request, no long cache), `requirePermission(perm)`, `hasPermission()`; `requireStepUp()` (TOTP within 5 min, stored on the session).
- `server/audit.ts`: `audit({ action, permission, target, reason, metadata, result })`; called by every write.
- UI: `<Can permission="…">` to hide what an admin can't use (the server re-checks); navigation built from permissions.
- Screens: **Admins** (list, invite with roles, disable/enable, end sessions, see roles), **Roles** (built-in read-only, custom create/edit with permission checkboxes grouped by area, credit limits), **Audit log** (filters by admin, action, target, date; CSV export).
- **Approvals (four eyes, A3):** table `approval_requests`: `id`, `kind` (`credit_adjustment` | `ip_reveal`), `requesterId`, `targetUserId`, `payload` (JSON: the exact change, e.g. `{ delta, category }`), `reason`, `status` (`PENDING` | `APPROVED` | `REFUSED` | `EXPIRED` | `EXECUTED`), `deciderId`, `decisionNote`, `decidedAt`, `expiresAt` (24 h), `executedAt`, `validUntil` (IP reveals: 1 h after approval). Service `server/approvals.ts` (`requestApproval()`, `decide()`, `consumeApproval()` — one use only, in a transaction). Screen **Approvals** (pending for me, my requests, history); an email to everyone who can decide when a request is created. Nobody decides their own request.
- **Owner and Admin roles:** exactly one Owner; the Owner role is never assignable, only transferred (`ownership_transfers`: `fromId`, `toId`, `status`, `expiresAt` 48 h; both sides step-up; the old Owner becomes an Admin). Guards: nobody acts on the Owner's account (disable, end sessions, change roles, reset two-factor) except the Owner; an Admin can't transfer ownership; nobody grants a permission they don't have; role changes need step-up.

**Tests:** every built-in role's permission list matches A3; each screen/route refuses an admin without the permission (a table-driven test listing every route with its permission, failing for a route without one); Owner guards (an Admin can't touch the Owner; the Owner role can't be assigned; transfer needs both sides); approvals (own request refused, used once, expiry); audit rows written for each write.

**Done when:** the owner can invite a "Support" admin who sees only Support's areas.

### Step 1.4 — Console shell and design [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/1-4-console-shell` from `origin/dev`: the whole step (shell, navigation, shared components).

**Why:** one consistent frame for every later screen.

**Backoffice:**
- App shell: sidebar grouped as **Overview · People · Support · Billing · Costs · Operations · Admin**, filtered by permission; top bar with the environment badge, a **global search** box (filled in Step 4.1), the admin's menu (profile, two-factor, sessions, sign out).
- Shared components: `PageHeader`, `DataTable` (server-side pagination by cursor, sorting, filters in the URL), `KeyValue` panel, `StatusBadge`, `Money` (micro-USD → formatted), `Credits`, `DateTime` (local + UTC tooltip), `ConfirmDialog` (names the target, needs a reason, optional typed confirmation), `ReasonField`, `EmptyState`, `ErrorState` (shows the request id).
- Light and dark theme, keyboard accessible, readable at 1280 px and usable on a phone (tables scroll inside their card).
- Overview page placeholder (filled in Step 3.3).

**Done when:** the shell renders for each built-in role with only that role's sections.

## Phase 2 — The bridge to Klecx

### Step 2.1 — Admin API authentication in Klecx [K]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-2-1-admin-api-auth` from Klecx's `origin/dev`: token verification, `route({ admin })`, existing admin routes moved to tokens, `audit_logs` migration, `GET /api/v1/admin/meta`, privacy DTO test, key-generation script, docs.
- `vyraxity/klecx-backoffice`: only the `CLAUDE.md` progress update (a small docs PR, or together with the next [B] step).

**Why:** Klecx must accept admin calls only from the backoffice, with the admin's identity and permissions (A2), and record them.

**Klecx:**
- `server/http/admin-token.ts`: verify the `Authorization: Backoffice <jwt>` token (`jose`; EdDSA only; `kid` lookup in `BACKOFFICE_PUBLIC_KEYS`; `iss`, `aud` = `BACKOFFICE_AUDIENCE`, `exp`/`iat` with ±30 s; `jti` replay check in Redis with 120 s TTL — the in-memory store in tests; `htm`, `htu`, `bh`). Returns `AdminActor { adminId, email, perms, requestId, reason? }`.
- `route()` gets `admin: "<permission>"`: such routes skip the cookie session and origin check, require the token and the permission, and pass `ctx.admin`. Logs `adminId` and the backoffice request id. Rate limit per admin.
- Move every existing `/api/v1/admin/*` route to `admin:` (`users/:id/suspend` → `users.moderate`, `reset-two-factor` → `users.security`, `purge-deleted` → `users.erase`, `reset-username-limit` → `users.profile`, `features` → `features.read` / `features.manage`, `alerts` → `alerts.read` / `alerts.manage`, `metrics` → `metrics.read`, `monitoring/test-error` → `alerts.manage`). Services that took an `Actor` with `role = ADMIN` take an `AdminActor` (or a small union) instead. The cookie + `User.role = ADMIN` path is kept **only when `NODE_ENV !== "production"`**, for local use until Step 7.2.
- **Schema:** `audit_logs` gets `actor_type` (`USER` | `ADMIN` | `SYSTEM`, default `USER`), `admin_id`, `admin_email`; `user_id` becomes nullable. Admin actions write `actor_type = ADMIN`, `target_id` = the person. One migration, backwards compatible.
- `GET /api/v1/admin/meta` (any valid token): Klecx environment name, version (git SHA), and the list of admin routes with their method and permission, used by the backoffice's contract test.
- `lib/schemas/admin/`: response DTOs; `__tests__/step-bo-2-1-admin-dto-privacy.test.ts` fails if any admin response contains a forbidden key (`title`, `content`, `text`, `prompt`, `body`, `markdown`, `token`, `secret`, `answer`, `transcript`, …) outside an explicit allow-list (`billing event payload`, `support ticket message`).
- `scripts/generate-signing-key.mjs`: prints a new Ed25519 key pair as JWKs (private for the backoffice, public for Klecx) and a `kid`.
- Coverage test like rule 14: every `app/api/v1/admin/**` route method declares `admin:`; a token without the permission gets 403; a token for another audience, an expired one, a replayed `jti` and a token for another path get 401.
- Docs: `docs/admin-api.md` (auth, errors, permissions, how to add a route); `CLAUDE.md` (a "Backoffice" key decision and the new rule: admin routes use `route({ admin })`); `ADMIN_CONSOLE.md` (answer the open question: admin API routes; point to this guide); `README.md` env table.

**Env (Klecx):** `BACKOFFICE_PUBLIC_KEYS` (JSON array of public JWKs), `BACKOFFICE_AUDIENCE` (`klecx-local` | `klecx-preview` | `klecx-production`). Without them every admin route answers 401 (the app runs normally).

**Done when:** a token signed with the test key reaches `GET /api/v1/admin/meta`; all existing admin routes work with tokens and are refused without them in production mode; the privacy and coverage tests pass.

### Step 2.2 — Klecx client and connection page [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/2-2-klecx-client` from `origin/dev`: the whole step (token signing, typed client, fake Klecx, connection page, contract test).

**Why:** one typed, audited way for the backoffice to call Klecx.

**Backoffice:**
- `server/klecx/token.ts`: signs the per-request token (A2) from `BACKOFFICE_SIGNING_KEY` / `BACKOFFICE_KEY_ID`, with the admin's current permissions.
- `server/klecx/client.ts`: `klecx.get(path, schema)`, `klecx.post(path, body, schema, { reason, idempotencyKey })`. Validates every response with a zod schema (`lib/schemas/klecx/*`; unknown keys stripped). Maps Klecx errors (`{ error: { code, message } }`) to typed errors shown with the request id. 10 s timeout, one retry for idempotent GETs, none for writes.
- `server/klecx/fake.ts`: an in-process fake of the admin API for tests and Playwright (`KLECX_FAKE=true`, refused when `APP_ENV` is `preview` or `production`).
- **Connection page** (Admin → Connection, `settings.manage`): which Klecx it talks to, Klecx's version, latency, and the result of the contract check.
- Contract test (`__tests__/klecx-contract.test.ts`): runs against a recorded `meta` response; fails if Klecx names a permission that isn't in the catalog. A CI job can run it against preview's live `meta` (optional, needs the preview key as a GitHub secret).

**Env:** `KLECX_API_URL`, `KLECX_AUDIENCE`, `BACKOFFICE_SIGNING_KEY` (private JWK), `BACKOFFICE_KEY_ID`.

**Owner:** run `node scripts/generate-signing-key.mjs` in the Klecx repository once per environment; put the private key in the backoffice's Vercel environment (Preview scoped to `dev`, and Production) and the public key in Klecx's (same environments). Never paste either into chat.

**Done when:** the connection page on preview shows `dev.klecx.com`'s version and a green contract check.

## Phase 3 — Cost and usage tracking

### Step 3.1 — Provider price book and per-call cost records [K]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-3-1-cost-records` from Klecx's `origin/dev`: the whole step (provider price book, `ai_cost_records`, recording at settlement, `record-ai-costs` job, backfill script).
- `vyraxity/klecx-backoffice`: only the `CLAUDE.md` progress update (a small docs PR, or together with the next [B] step).

**Why:** every AI call's provider cost and Klecx's charge, recorded **when it happens**, kept permanently, without content (A5). Today costs are recomputed from `generations.usage` with Klecx's charge prices instead of the provider's (see A5), and `generations` rows are deleted with their workspace.

**Klecx:**
- `lib/ai/provider-prices.ts`: the **provider price book**: per model key (and search, TTS, image), a list of `{ from: ISO date, in, out, audioIn?, perImage?, perSearchQuery?, perAudioSecond?, ttsTextIn? }` and a `PRICE_BOOK_VERSION`. Today's values (from CLAUDE.md, confirmed 2026-11-24 on the provider's Standard tab):
  - `text-economy` (`gemini-3.1-flash-lite`): in $0.25, audio in $0.50, out $1.50.
  - `text-standard` (`gemini-3.8-flash`): $0.75 / $3.75 until 2026-12-31; $1.50 / $7.50 from 2027-01-01.
  - `audio-transcribe`: as economy (audio in $0.50).
  - Search (grounding): $0.014 per query; 5,000 requests/month free; 1,500/day cap.
  - Read-aloud: $0.00015 per audio second and $0.50 per 1M text tokens until 2026-12-31; $0.0003 and $1.00 from 2027-01-01 (as `lib/speech/pricing.ts`).
  - `image-standard`: $0.067 per image.
  - A test checks the price book against these numbers, so a change is always deliberate. The catalog (`model-catalog.ts`) keeps the **charge** prices; nothing about credits changes.
- `server/monitoring/costs.ts`: `generationCostUsd()` reads the **provider** price book at the call's time. The metrics and cost alerts are then right (note the change in the PR: Standard Reasoning's cost in metrics halves until 2027).
- **Schema:** `ai_cost_records`, one row per finished AI call (COMPLETED, FAILED or CANCELLED with any usage or credits), **no foreign keys** (it must outlive workspaces and anonymized accounts):
  `id` (= generation id), `created_at` (call start), `finished_at`, `kind`, `status`, `model_key`, `provider_model_id`, `billed_account_id`, `actor_id`, `payer_plan` (the plan the payer was on), `payer_interval`, `input_tokens`, `audio_input_tokens`, `output_tokens`, `thought_tokens`, `searches`, `search_queries`, `search_input_tokens`, `search_output_tokens`, `audio_seconds`, `chars`, `images`, `provider_cost_micro_usd`, `credits_charged`, `list_value_micro_usd`, `realized_value_micro_usd`, `usd_per_credit_micro` (payer's value per credit used), `price_book_version`. **No workspace id, no titles, no content.** Indexes: `(created_at)`, `(billed_account_id, created_at)`, `(actor_id, created_at)`.
- `server/monitoring/cost-records.ts`: `recordAiCost(generationId)`: reads the generation, its ledger net, the payer's allowance plan, computes the three values (A5), upserts the row (idempotent). Called **where each call is settled or released** (answers, Asks, the queue, reviews, titles, transcription, read-aloud segments, images), after the transaction commits, never failing the user's request (errors logged and retried by the job below).
- Job `record-ai-costs` (5-minute group, `lib/jobs/schedules.ts` + the workflow): picks finished generations without a cost row (a safety net), batch per run.
- `scripts/backfill-ai-costs.mjs` (`--apply`): creates rows for every existing finished generation, marking `price_book_version = "backfill"`. Payer plan from the subscription at that time when known, else the current one.
- Account erasure (`purgeDeletedAccount()`) keeps cost rows (ids only, like the credit ledger). Privacy Policy: check that "usage records kept for accounting" already covers it; adjust the text in `en`/`es`/`fr` if not.

**Tests:** cost of each kind from known usage (including audio tokens, thought tokens, searches, the 2027 switch); realized value for Free / Lite monthly / Pro yearly; row survives the workspace's purge; idempotent upsert; the job fills a missing row; recording failure doesn't fail the call.

**Done when:** every new AI call on preview gets a cost row, the backfill has run on preview, and `SUM(provider_cost)` for a day matches the metrics endpoint for that day.

### Step 3.2 — Cost rollups and the cost API [K]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-3-2-cost-api` from Klecx's `origin/dev`: the whole step (`cost_daily`, `cost_daily_accounts`, `revenue_daily`, `usage_snapshot_daily`, `rollup-costs` job, `/api/v1/admin/costs/*` routes).
- `vyraxity/klecx-backoffice`: only the `CLAUDE.md` progress update (a small docs PR, or together with the next [B] step).

**Why:** dashboards must stay fast at any volume, and the backoffice gets aggregates, not per-call lists (A4).

**Klecx:**
- **Schema:** `cost_daily`: `day`, `kind`, `model_key`, `payer_plan`, `calls`, `failed_calls`, `input_tokens`, `output_tokens`, `thought_tokens`, `audio_input_tokens`, `searches`, `search_queries`, `audio_seconds`, `images`, `provider_cost_micro_usd`, `credits_charged`, `list_value_micro_usd`, `realized_value_micro_usd`, `distinct_payers`; unique `(day, kind, model_key, payer_plan)`. `cost_daily_accounts`: `day`, `billed_account_id`, `calls`, `provider_cost_micro_usd`, `credits_charged`, `realized_value_micro_usd` (for top accounts and a person's costs).
- Job `rollup-costs` (hourly): recomputes today and yesterday from `ai_cost_records` (recompute, not increment, so it's always idempotent and late rows are caught); a backfill flag recomputes a range.
- `revenue_daily` (same job): from `billing_events`: payments, refunds, disputes per day and plan (USD), payment count; the fee field if Creem's payload has one (check a real test-mode payload and record which field, or that there is none, in `docs/admin-api.md`; same for whether `amountPaid` includes tax).
- Non-AI usage, daily snapshot `usage_snapshot_daily`: stored bytes per kind (attachments, read-aloud cache, exports, support screenshots), emails sent (notifications with an email status of SENT + auth emails counted from the email module), active accounts, paying accounts per plan.
- Admin routes (`costs.read` unless noted), each with `from`, `to` (UTC days, ≤ 366):
  - `GET /api/v1/admin/costs/summary`: totals and the previous period for comparison: provider cost, list value, realized value, margin, calls, credits, searches (+ month-to-date vs 5,000 free), audio seconds; revenue, refunds, breakage.
  - `GET /api/v1/admin/costs/timeseries?groupBy=kind|model|plan`: per day.
  - `GET /api/v1/admin/costs/breakdown?by=kind|model|plan`: per group with averages (cost per call, per 1k output tokens, margin %).
  - `GET /api/v1/admin/costs/unit-economics`: per plan and interval: paying accounts, revenue per account, provider cost per account (mean, median, p95), margin per account, accounts whose cost exceeded their payment (count only).
  - `GET /api/v1/admin/costs/top-accounts?limit=50` (`costs.accounts`): by provider cost: account id, plan, calls, provider cost, realized value, margin. Email only with `users.pii` (the route checks the token's `perms`).
  - `GET /api/v1/admin/users/:id/costs` (`costs.accounts`): that person's daily cost, credits and value, split by kind and model, and how much of it was spent in other people's workspaces vs paid by them (counts and sums only, no workspace ids).
  - `GET /api/v1/admin/usage/snapshot`: the daily usage snapshot (storage bytes, emails, active/paying accounts).
- Every route reads the daily tables only (never scans `ai_cost_records` for more than today).

**Tests:** rollup equals the sum of records; recompute is idempotent; permissions (`costs.read` vs `costs.accounts`, email hidden without `users.pii`); privacy DTO test covers the routes; range limits.

**Done when:** the routes answer in under 300 ms on preview with a year of rollups seeded in a test.

### Step 3.3 — Cost dashboards [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/3-3-cost-dashboards` from `origin/dev`: the whole step (Overview, Costs pages, person's Costs tab).

**Why:** see cost against revenue at a glance, and spot unprofitable patterns.

**Backoffice (Costs section and Overview):**
- **Overview** (any admin with `costs.read` or `metrics.read`, each card shown only with its permission): month-to-date net revenue, AI provider cost, margin %, paying accounts per plan, credits used, open alerts, failed jobs, billing events needing attention.
- **Costs → Summary:** range picker (7/30/90 days, month, custom), the summary cards with change vs previous period, a stacked area chart of provider cost by kind, a line of realized value, a table view.
- **Costs → Explorer:** group by kind / model / plan, metric (provider cost, credits, realized value, margin, calls, tokens, searches, audio seconds), chart + sortable table, CSV export.
- **Costs → Plans (unit economics):** per plan and interval: price, credits, value per credit, average provider cost per paying account, margin per account, share of accounts that cost more than they paid. A **what-if** box: change a plan's price or credits, or a provider price, and see the projected monthly margin at the last 30 days' usage (computed in the browser, nothing saved).
- **Costs → Top accounts** (`costs.accounts`): the 50 costliest accounts in the range, linking to the person's page (Step 4.1).
- **Search free tier:** month-to-date grounded requests against 5,000 free and today's against the 1,500 daily cap.
- On a person's page (Step 4.1), a **Costs** tab (`costs.accounts`): daily cost, credits, value and margin, split by kind and model.
- Every number shows how it's computed in a tooltip (A5), "estimated" where it is.

**Tests:** each page hidden without its permission; formatting of micro-USD; what-if math against fixtures.

**Done when:** the owner can answer "what did AI cost us last month, per plan, and what did we earn" from the preview without SQL.

### Step 3.4 — Vendor invoices, fixed costs and calibration [B]

**Where the work happens:**
- `vyraxity/klecx`: no change.
- `vyraxity/klecx-backoffice` — branch `step/3-4-pnl-invoices` from `origin/dev`: the whole step (vendors, cost entries, cost settings, P&L page, Cloudinary usage job).

**Why:** the full monthly P&L, and a check that AI estimates match the provider's invoice (A5 §4–6).

**Schema (backoffice):**
- `vendors`: `id`, `key` (`ai_provider`, `cloudinary`, `resend`, `vercel`, `database`, `upstash`, `sentry`, `domains`, `creem_fees`, `other`), `name`, `category` (`ai` | `infrastructure` | `payments` | `other`).
- `cost_entries`: `id`, `vendorId`, `month` (yyyy-mm), `kind` (`invoice` | `estimate` | `recurring`), `amountMicroUsd`, `currency` + `originalAmount` (when not USD), `note`, `createdById`, timestamps. A recurring entry repeats every month until an end month and is replaced by that month's invoice.
- `cost_settings`: Creem fee rate (percent + fixed per payment; default 3.9 % + $0.40), storage $/GB fallback, monthly budget per vendor, effective from a month (history kept).

**Backoffice:**
- **Costs → Monthly P&L:** the formula in A5 §4 per month: revenue (from Klecx), refunds, fees (payload or rate), net revenue, AI cost (estimated, invoiced, calibrated), other vendors, contribution; 12-month trend.
- **Costs → Vendors & invoices** (`costs.manage`): enter invoices and recurring costs, see estimated vs invoiced per vendor and the calibration factor.
- **Cloudinary usage** (owner, 2026-11-30: yes, with a separate read-only key): a daily server job in the backoffice reads Cloudinary's Admin API usage (credits, storage, bandwidth) for the matching environment and stores the numbers as a daily `estimate`. Otherwise the storage estimate is Klecx's stored bytes × the configured rate.
- All edits audited.

**Env (optional):** `CLOUDINARY_USAGE_CLOUD_NAME`, `CLOUDINARY_USAGE_API_KEY`, `CLOUDINARY_USAGE_API_SECRET` (read-only use; never the upload credentials of Klecx).

**Done when:** a month on preview shows a complete P&L with at least the AI cost and one fixed cost, and estimated vs invoiced for the AI provider after the owner enters the invoice.

### Step 3.5 — Cost alerts and budgets [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-3-5-cost-alerts` from Klecx's `origin/dev`: new cost checks in `server/monitoring/alerts.ts`, `monitoring_settings` table, thresholds route.
- `vyraxity/klecx-backoffice` — branch `step/3-5-cost-alerts` from `origin/dev`: alerts list entries for the new checks and the Budgets page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Why:** catch a runaway cost (a bug, abuse, a price change) the same day.

**Klecx:** new checks in `server/monitoring/alerts.ts` (run by the existing `run-alerts` job), reading `cost_daily` / `cost_daily_accounts`: `cost_daily_spike` (today's provider cost > N × the 14-day daily average), `account_cost_spike` (one account's cost today > X USD or > its plan's monthly price; names the account id), `plan_margin_negative` (a plan's 7-day realized value < its provider cost), `budget_exceeded` (month-to-date AI cost > the budget sent by the backoffice). Thresholds move from code constants to a `monitoring_settings` table, read with the code values as defaults, editable through `PUT /api/v1/admin/monitoring/thresholds` (`alerts.manage`; audited).

**Backoffice:** Operations → Alerts shows these with links to the account (Step 4.1) or the cost view; Costs → Budgets (`costs.manage`) sets monthly budgets per vendor (sent to Klecx for the AI budget).

**Done when:** a seeded spike on preview raises the alert email and shows in the backoffice with a link to the account.

## Phase 4 — People and support

### Step 4.1 — Find a person and the account page [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-1-user-lookup` from Klecx's `origin/dev`: search, person, audit and sign-in-IP routes (section **Klecx**).
- `vyraxity/klecx-backoffice` — branch `step/4-1-user-lookup` from `origin/dev`: global search, person page and its tabs, internal notes, IP reveal panel (section **Backoffice**).
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** `ADMIN_CONSOLE.md` §5 (lookup), §14 (state), §15 (sign-in methods, read), §20 (two-factor state), §7/§16 (summary only; full views in Phase 5).

**Klecx:**
- `GET /api/v1/admin/users/search?q=` (`users.read`): by exact email, username, user id, Creem customer id or subscription id, or an email prefix (≥ 3 characters; with `users.pii` only). At most 20 results: id, masked or full email (per `users.pii`), username, plan, status flags, created date.
- `GET /api/v1/admin/users/:id` (`users.read`; personal fields with `users.pii`): account (created, email verified, role, last sign-in, sessions count), state (`deletedAt`, `suspendedAt` + reason, credits `frozenAt`, two-factor on and whether locked now, deletion request and purge date), sign-in methods (provider names only), subscription summary and effective plan, credit balance (plan + top-up) and current allowance, counts (owned workspaces and projects, memberships in others', collaborators), collaborator grace state, recent audit entries (actions, dates, admin emails; no metadata beyond ids and reasons), support tickets count, exports count.
- `GET /api/v1/admin/users/:id/audit?cursor` (`users.read`): the person's full `audit_logs` history.
- `GET /api/v1/admin/users/:id/sign-in-ips` (needs `users.ip` with `ipSubject` = this id in the token, A3): the person's sessions' IP address, browser, created and last active, newest first, 50 at most. Audit `ADMIN_VIEWED_IPS` with the approval id.

**Backoffice:**
- Global search in the top bar (Enter → results page; a single exact match opens the person).
- **Person page** with tabs: Overview (the above), Billing (Phase 5), Credits (Phase 5), Costs (Step 3.3), Support (Step 4.5), Exports (Step 4.4), History (Klecx audit + backoffice audit for this person, merged by date).
- **Internal notes** (backoffice table `user_notes`: `klecxUserId`, `adminId`, `body`, `createdAt`, `editedAt`; `support.manage`): free text by admins about the person, never sent to Klecx; shown on every tab.
- Every page view of a person with `users.pii` is written to the backoffice audit (`user.viewed`, no data), so who looked at whom is traceable.

- **Sign-in IPs** panel on the person's page: hidden; "Request to see IP addresses" (`users.ip.request`, reason required) creates an approval request; once the Owner or an Admin approves, the requester sees the list for 1 hour.

**Done when:** support can find a person by email or Creem id and see their state in one page, and an approved IP reveal shows the IPs for an hour and then hides them.

### Step 4.2 — Account actions [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-2-account-actions` from Klecx's `origin/dev`: revoke-sessions, rename-username, reserved-username-conflicts routes; `identityCheck` on reset-two-factor.
- `vyraxity/klecx-backoffice` — branch `step/4-2-account-actions` from `origin/dev`: the Actions menu and the Reserved usernames page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §14 (suspend, freeze), §9 (username limit), §24 (rename), §20 (two-factor reset), sessions.

**Klecx:** existing routes (Step 2.1) plus:
- `POST /api/v1/admin/users/:id/revoke-sessions` (`users.security`): ends every session, audit `ADMIN_REVOKE_SESSIONS`.
- `POST /api/v1/admin/users/:id/rename-username { username }` (`users.profile`): validates like `validateUsernameFormat()` (including the reserved names), unique, doesn't count against the person's change limit, emails the person, audit `ADMIN_RENAME_USERNAME`.
- `GET /api/v1/admin/users/reserved-username-conflicts` (`users.read`): what `scripts/list-reserved-username-conflicts.mjs` prints.
- `reset-two-factor` takes `{ identityCheck }` (required note of how identity was verified), stored in the audit metadata.

**Backoffice:** an **Actions** menu on the person's page, each action shown only with its permission, each with `ConfirmDialog` + reason (and step-up where A3 says): Suspend (with "also freeze credits"), Unsuspend, Freeze / Unfreeze credits, Reset username limit, Rename username, Reset two-factor (identity-check note required), End all sessions. (These act on Klecx accounts; the Owner rules of A3 are about backoffice staff accounts.) People → **Reserved usernames** lists conflicts with a rename button.

**Done when:** each action works on preview, shows on the person's history in both apps, and is refused for an admin without the permission.

### Step 4.3 — Account access recovery [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-3-access-recovery` from Klecx's `origin/dev`: change-email, remove sign-in method, send-password-link routes.
- `vyraxity/klecx-backoffice` — branch `step/4-3-access-recovery` from `origin/dev`: the Recovery panel.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §15.

**Klecx** (`users.security`, step-up enforced by the backoffice, every action audited and the person emailed):
- `POST /api/v1/admin/users/:id/change-email { newEmail, identityCheck }`: refuses throwaway domains and addresses in use; sets the email as verified (support verified the person), revokes sessions, emails **both** addresses.
- `DELETE /api/v1/admin/users/:id/sign-in-methods/:provider { identityCheck }`: may remove even the last method only when a set-password link is sent in the same call.
- `POST /api/v1/admin/users/:id/send-password-link`: Better Auth's reset link to the account's email (works for social-only accounts: it creates the password on use; check how Better Auth handles a missing `credential` account and adapt, or reuse the "add a password" code flow from pre-10.6 fix PR 5).

**Backoffice:** a **Recovery** panel on the person's page with the three actions and a checklist shown before them (what support must verify, from `ADMIN_CONSOLE.md` §20).

**Done when:** on preview, support moves a test account to a new email and the test person signs in with it.

### Step 4.4 — Deletions and data exports [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-4-deletions-exports` from Klecx's `origin/dev`: deletions list, restore, purged-ids and export routes; `restoreAccount()` refactor.
- `vyraxity/klecx-backoffice` — branch `step/4-4-deletions-exports` from `origin/dev`: Deletions page, Exports tab, the daily note clean-up job.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §18, §19.

**Klecx:**
- `GET /api/v1/admin/deletions?status=pending|purged|failed&cursor` (`users.deletion`): account id, requested, purge-after, purged, last error code.
- `POST /api/v1/admin/users/:id/restore { identityCheck }` (`users.deletion`): same effect as the restore link (refactor `restoreAccount()` to take a user id internally), audit `ADMIN_RESTORE_ACCOUNT`, email the person.
- `purge-deleted` (exists) stays `users.erase` with `force` (step-up).
- `GET /api/v1/admin/users/purged?since=` (`users.read`): ids of accounts erased since a time (for the backoffice's note clean-up).
- `GET /api/v1/admin/users/:id/exports` (`exports.manage`): status, size, files included/left out, error code, dates (no file links). `POST /api/v1/admin/exports/:id/rerun` and `POST /api/v1/admin/users/:id/exports/allow-extra` (lets the next request skip the 24-hour limit once).

**Backoffice:** People → **Deletions** (list, filters, restore, erase now); the person's **Exports** tab with re-run and "allow one more". A daily backoffice job deletes `user_notes` of accounts Klecx reports as erased (audited as `system`).

**Done when:** a test account deleted on preview can be restored from the backoffice and its notes disappear after a forced erase.

### Step 4.5 — Support tickets [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-5-support-tickets` from Klecx's `origin/dev`: support ticket list, detail and status routes.
- `vyraxity/klecx-backoffice` — branch `step/4-5-support-tickets` from `origin/dev`: Support inbox, ticket page, `ticket_notes`.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §11.

**Klecx:**
- `GET /api/v1/admin/support-tickets?status&topic&cursor` (`support.read`): id, topic, status, created, the person's id (email with `users.pii`), has screenshots.
- `GET /api/v1/admin/support-tickets/:id` (`support.read`): the ticket as the person submitted it, short-lived screenshot links (`supportScreenshotLinks()`), the person's plan and subscription status, and for billing topics the refund eligibility (`getRefundEligibility()`).
- `PATCH /api/v1/admin/support-tickets/:id { status }` (`support.manage`): Open / In progress / Resolved / Closed; the person sees it in Settings → Support; audit.

**Backoffice:** Support → **Inbox** (filters, oldest open first, age shown), ticket page with the person's summary, internal notes on the ticket (backoffice table `ticket_notes`), status change, links to the person's page. Replies stay by email for now (from the support mailbox); a reply composer can come later.

**Done when:** a ticket submitted on preview appears in the inbox and its status change shows in the person's Settings → Support.

### Step 4.6 — Collaborator-limit grace periods [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-6-member-limit-graces` from Klecx's `origin/dev`: grace list, extend and restore routes (`extendGrace()`).
- `vyraxity/klecx-backoffice` — branch `step/4-6-member-limit-graces` from `origin/dev`: the Over collaborator limit page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §8.

**Klecx:** `GET /api/v1/admin/member-limit-graces?state=active|enforced` (`users.read`), `POST /api/v1/admin/users/:id/member-limit-grace/extend { days ≤ 30, reason }` and `POST /api/v1/admin/users/:id/member-limit-grace/restore { reason }` (`collaborators.manage`; `restoreWithinLimit()` / a new `extendGrace()`), audited.

**Backoffice:** People → **Over collaborator limit**: owner, plan, collaborators vs limit, grace end, suspended members count; extend / restore.

**Done when:** a seeded over-limit owner on preview shows with the right end date and can be extended.

### Step 4.7 — Blocked sign-up email domains [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-4-7-blocked-domains` from Klecx's `origin/dev`: `blocked_email_domains` table, sign-up check reads it, admin routes.
- `vyraxity/klecx-backoffice` — branch `step/4-7-blocked-domains` from `origin/dev`: the Blocked domains page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §10.

**Klecx:** **Schema** `blocked_email_domains` (`domain` unique, `reason`, `added_by_admin_id`, `created_at`). `server/auth/disposable-email.ts` checks the built-in list **and** the table (cached 60 s). `GET|POST|DELETE /api/v1/admin/blocked-domains` (`signups.manage`), audited.

**Backoffice:** People → **Blocked domains**: list, add (with reason), remove; a "test an address" box.

**Done when:** a domain added from the backoffice is refused at sign-up on preview within a minute.

## Phase 5 — Billing and credits

### Step 5.1 — Subscriptions and their actions [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-5-1-subscriptions` from Klecx's `origin/dev`: subscription read, cancel, change-plan, clear-dispute and refund-approval routes (and the clear-dispute service).
- `vyraxity/klecx-backoffice` — branch `step/5-1-subscriptions` from `origin/dev`: Billing tab, Disputes page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §5, §6, §12, §1.

**Klecx** (reads `billing.read`, writes `billing.manage` with reason, audited):
- `GET /api/v1/admin/users/:id/subscription`: status, plan, interval, effective plan (`resolveSubscriptionPlan()`), period, cancel at period end, provider ids, last event time, refund eligibility.
- `POST /api/v1/admin/subscriptions/:id/cancel { when: "period_end" | "now" }`: through `BillingProvider` (Creem), state applied as the webhook would.
- `POST /api/v1/admin/subscriptions/:id/change-plan { plan, interval, proration, creditsAction: "none" | "set_to_plan" | { adjust: n } }`: `changeSubscriptionPlan()` with the chosen proration, then the credits as chosen (`adjust()`), member limits applied (`applyMemberLimitForPlanChange()`).
- `POST /api/v1/admin/subscriptions/:id/clear-dispute { status: "ACTIVE" | "CANCELED" | "EXPIRED" }`: the service §1 asks for (status, unfreeze of `billing_frozen`, member limits if the plan changes).
- `POST /api/v1/admin/refund-approvals { subscriptionId, amount, note }` (`billing.manage`): records who approved a refund (§6). The refund itself is still issued in Creem's dashboard; the webhook does the rest.

**Backoffice:** the person's **Billing** tab: subscription card, effective plan, refund eligibility with the policy, actions (Cancel at period end / now, Change plan with a preview of the credit effect, Clear dispute, Record refund approval), the billing events of this person (from Step 5.3). Billing → **Disputes**: every DISPUTED subscription.

**Done when:** on preview (Creem test mode), an admin cancels and changes a test subscription and the webhooks that follow leave the same state.

### Step 5.2 — Credits: balance, grants, history, adjustments [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-5-2-credits` from Klecx's `origin/dev`: credits, credit-history, usage and adjust routes (adjust checks the approval).
- `vyraxity/klecx-backoffice` — branch `step/5-2-credits` from `origin/dev`: Credits tab, Adjust credits with four-eyes requests, Adjustments page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §3, §7, §16.

**Klecx:**
- `GET /api/v1/admin/users/:id/credits` (`credits.read`): balance (plan, top-up), frozen, current allowance (`allowancePlan`, `allowanceKey`), next reset, `decideGrant()`'s explanation of the next grant, last grants/expiries/refunds.
- `GET /api/v1/admin/users/:id/credit-history?cursor&type&format=csv` (`credits.read`): `listCreditHistory()` for that person, without workspace titles (A4).
- `GET /api/v1/admin/users/:id/usage/summary|timeseries|by-member` (`credits.read`): the `server/services/usage.ts` functions for that person, member names replaced by ids unless `users.pii`.
- `POST /api/v1/admin/users/:id/credits/adjust { delta, reason, category }` (`credits.adjust`): `adjust()` with the admin as actor (ADJUST ledger entry, idempotency key from the request); `category` = `lost_payment` | `outage_compensation` | `support_gesture` | `correction` | `other`. The token carries the admin's **adjustment limit**; above it Klecx requires the token's `approvalId` and approved `delta` (four eyes, A3) and records the approval id in `audit_logs` (defence in depth). A negative adjustment never takes the balance below 0.

**Backoffice:** the person's **Credits** tab: balance and allowance card ("why do I have N credits?"), history table with filters and CSV, usage charts, **Adjust credits** (amount, category, reason; above the requester's role limit, or over 5,000 credits for anyone, it becomes an approval request (A3, four eyes) and runs only after another staff member approves it). Billing → **Adjustments**: every adjustment, by whom and why, with monthly totals per category.

**Done when:** support adds 100 credits to a test account on preview, the person sees them, and the adjustment shows in both apps' audit and in the person's history.

### Step 5.3 — Billing events inbox, re-run, checkout troubleshooting [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-5-3-billing-events` from Klecx's `origin/dev`: billing-event list/detail/re-run and checkouts routes.
- `vyraxity/klecx-backoffice` — branch `step/5-3-billing-events` from `origin/dev`: Events inbox, event page, Checkouts on the Billing tab.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §4, §13.

**Klecx:**
- `GET /api/v1/admin/billing-events?status&type&reason&userId&cursor` (`billing.read`): id, provider event id, type, status, error/ignore reason, user id, received/processed.
- `GET /api/v1/admin/billing-events/:id` (`billing.read`): the payload (allow-listed in the privacy test).
- `POST /api/v1/admin/billing-events/:id/rerun` (`billing.manage`): processes the stored event again through the state machine with the same idempotency rules (a paid event never grants twice), records the result.
- `GET /api/v1/admin/users/:id/checkouts` (`billing.read`): `billing_checkouts` with their matching events and status, side by side.

**Backoffice:** Billing → **Events inbox** (default filter: FAILED and the ignore reasons that need a person, as in §4), event page with payload viewer and re-run; the person's Billing tab shows **Checkouts** for "I paid but my plan isn't active".

**Done when:** a deliberately unmatched test event on preview appears in the inbox, and after linking the checkout, re-run applies it.

### Step 5.4 — Dispute evidence pack [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-5-4-dispute-evidence` from Klecx's `origin/dev`: the dispute-evidence route.
- `vyraxity/klecx-backoffice` — branch `step/5-4-dispute-evidence` from `origin/dev`: the Download evidence button.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §2.

**Klecx:** `GET /api/v1/admin/subscriptions/:id/dispute-evidence?paymentId=` (`billing.read`): a ZIP (or JSON the backoffice zips) with the payment's billing events, the consent to immediate start (wording version and time), the credit ledger and usage of that payment's period (dates, credits, kinds and counts only; no content), sign-in dates (IP addresses only if an IP reveal for that person was approved, A3), and the plan's terms version.

**Backoffice:** "Download evidence" on a disputed subscription, audited.

**Done when:** a test dispute on preview produces a pack the owner agrees is enough for Creem.

### Step 5.5 — Subscriptions out of step with Creem [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-5-5-billing-drift` from Klecx's `origin/dev`: `billing_drifts` table written by `reconcile-billing`, drift list/resync/dismiss routes.
- `vyraxity/klecx-backoffice` — branch `step/5-5-billing-drift` from `origin/dev`: the Drift page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §23.

**Klecx:** `reconcile-billing` writes each drift to a new table `billing_drifts` (subscription id, reason, local and provider states, detected, resolved, resolved by) besides the log line. `GET /api/v1/admin/billing-drifts` (`billing.read`), `POST /api/v1/admin/billing-drifts/:id/resync` (`billing.manage`): fetches the subscription from Creem and runs the matching state-machine transition (never grants credits; a missed payment is fixed with a credit adjustment, Step 5.2), `POST …/dismiss { reason }`.

**Backoffice:** Billing → **Drift**: local vs Creem side by side, re-sync, dismiss, link to adjust credits.

**Done when:** a drift seeded on preview is shown and fixed by re-sync.

## Phase 6 — Operations

### Step 6.1 — Feature switches and the AI kill switch [B]

**Where the work happens:**
- `vyraxity/klecx`: no change. The routes exist (moved to tokens in Step 2.1).
- `vyraxity/klecx-backoffice` — branch `step/6-1-feature-switches` from `origin/dev`: the whole step (Feature switches page, paused banner).

**Covers:** §25 (Klecx routes exist; moved to tokens in Step 2.1).

**Backoffice:** Operations → **Feature switches**: every switch with state, "off by environment variable" (can't be changed here), pause reason, since, by whom; pause/resume with a required reason; `ai` and `signups` need step-up and typed confirmation ("pause ai"); history from Klecx's `audit_logs` (`FEATURE_PAUSED` / `FEATURE_RESUMED`). Linked from cost and provider alerts. A banner in the backoffice top bar when any switch is paused.

**Done when:** on preview, pausing `ai` from the backoffice shows Klecx's paused banner within a minute, and resuming clears it.

### Step 6.2 — Metrics dashboards [B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-6-2-metrics-dashboards` from Klecx's `origin/dev`: only if the owner wants the per-person limit-hits view: `GET /api/v1/admin/limit-hits`. Otherwise no change.
- `vyraxity/klecx-backoffice` — branch `step/6-2-metrics-dashboards` from `origin/dev`: the Metrics page.

**Covers:** §21 (metrics part).

**Backoffice:** Operations → **Metrics** from `GET /api/v1/admin/metrics` (`metrics.read`): calls per day and kind, success rate and failures by category, time to first token and total time (p50/p95) per model, searches, transcription and read-aloud seconds, Asks per workspace and depth, notes, refunds, disputes, webhook failures, sign-up funnel, plan-limit hits (with the per-person view when Klecx adds `GET /api/v1/admin/limit-hits?userId` in this step's small [K] part if the owner wants it). Cost numbers link to the Costs section (one source of truth: Phase 3).

**Done when:** every metric in the endpoint has a chart or a table.

### Step 6.3 — Alerts inbox [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-6-3-alerts-inbox` from Klecx's `origin/dev`: acknowledge/snooze columns on `monitoring_alerts`, acknowledge and snooze routes.
- `vyraxity/klecx-backoffice` — branch `step/6-3-alerts-inbox` from `origin/dev`: the Alerts page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §21 (alerts part).

**Klecx:** `monitoring_alerts` gets `acknowledged_at`, `acknowledged_by_admin_id`, `ack_note`, `snoozed_until`. `POST /api/v1/admin/alerts/:id/acknowledge { note }`, `POST …/snooze { hours ≤ 72, reason }` (`alerts.manage`). A snoozed alert key isn't emailed again until it ends. Thresholds editable (Step 3.5's table). `POST /api/v1/admin/alerts/run` and the test-error drill as buttons.

**Backoffice:** Operations → **Alerts**: open / acknowledged / snoozed, severity, links to the account or job they name, acknowledge and snooze, threshold editor (`alerts.manage`), "run checks now", "send a test error" (with a note on what to check in Sentry).

**Done when:** an alert raised on preview can be acknowledged and stops repeating while snoozed.

### Step 6.4 — Background jobs [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-6-4-background-jobs` from Klecx's `origin/dev`: jobs list, runs and run-now routes.
- `vyraxity/klecx-backoffice` — branch `step/6-4-background-jobs` from `origin/dev`: the Jobs page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §22.

**Klecx:** `GET /api/v1/admin/jobs` (`jobs.read`): each job with group, schedule, last run (status, counts, duration, error code), last success, lease state. `GET /api/v1/admin/jobs/:job/runs?cursor`. `POST /api/v1/admin/jobs/:job/run` (`jobs.run`): calls `runJob()` directly (not the cron secret), respects the lease, returns the counts; audited.

**Backoffice:** Operations → **Jobs**: table with overdue/failed highlighted, run history, "Run now" with confirmation for jobs that erase data (`purge-deleted`, `delete-accounts`).

**Done when:** "Run now" for `prune-job-runs` on preview shows the new run in the history.

### Step 6.5 — Read-aloud cache [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-6-5-speech-cache` from Klecx's `origin/dev`: speech-cache list and delete routes (and, if missing, a "copy diagnostic id" in the player).
- `vyraxity/klecx-backoffice` — branch `step/6-5-speech-cache` from `origin/dev`: the Read-aloud cache page.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

**Covers:** §17.

**Klecx:** `GET /api/v1/admin/speech-cache?voice&model&cursor` (`speech.manage`): key, voice, model, seconds, size, created, last used (never the text). `DELETE /api/v1/admin/speech-cache/:key` (file then row; the next play regenerates it). Totals (entries, bytes, seconds) in the usage snapshot (Step 3.2). A person's read-aloud history is already in their usage (`kind = SPEECH`).

**Backoffice:** Operations → **Read-aloud cache**: totals, search by key or voice, delete with reason. Since rows hold no text, support finds an entry from the person's report by the key shown in the player's error details (if Klecx doesn't show a key there yet, add "copy diagnostic id" to the player in this step's [K] part).

**Done when:** deleting an entry on preview makes the next play regenerate it.

## Phase 7 — Hardening and launch

### Step 7.1 — Security pass [K+B]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-7-1-security-pass` from Klecx's `origin/dev`: its part of the checklist (`docs/security-review.md`), fixes found.
- `vyraxity/klecx-backoffice` — branch `step/7-1-security-pass` from `origin/dev`: `docs/security.md`, fixes found.
- Order: open the Klecx PR first; the backoffice PR merges after the Klecx one is on Klecx's `dev`.

- Review against A2–A4 and A7 with a checklist in `docs/security.md` (backoffice) and a section in Klecx's `docs/security-review.md`: token verification (expiry, replay, audience, path binding), permission coverage tests, privacy DTO test, step-up on every action A3 lists, rate limits, CSP, cookies, session limits, audit completeness (a test that every write route writes an audit row), no secrets in logs, dependency audit, Gitleaks on both repositories.
- An external review (the same reviewer as Klecx's G2 if possible) of the token bridge and the credit/billing actions.
- Load: the cost and metrics pages with a year of seeded data stay under 1 s.

### Step 7.2 — Retire Klecx's cookie admin path [K]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-7-2-retire-cookie-admin` from Klecx's `origin/dev`: the whole step (remove the cookie admin path, docs).
- `vyraxity/klecx-backoffice`: only the `CLAUDE.md` progress update (a small docs PR, or together with the next [B] step).

- Remove the `User.role = ADMIN` cookie access to `/api/v1/admin/*` (Step 2.1 kept it for local development). Keep the `role` column (harmless) or drop it in a later cleanup with the owner's agreement. Update `CLAUDE.md`, `docs/admin-api.md`, `ADMIN_CONSOLE.md` (mark built entries).

### Step 7.3 — Go-live [B, owner]

**Where the work happens:**
- `vyraxity/klecx` — branch `step/bo-7-3-go-live` from Klecx's `origin/dev`: only production environment variables (`BACKOFFICE_PUBLIC_KEYS`, `BACKOFFICE_AUDIENCE`); no code.
- `vyraxity/klecx-backoffice` — branch `step/7-3-go-live` from `origin/dev`: `docs/runbook.md`, production setup.

- Production backoffice database; production signing key pair (new, never the preview one); Klecx production `BACKOFFICE_PUBLIC_KEYS` / `BACKOFFICE_AUDIENCE=klecx-production`; bootstrap the production owner; invite the team with their roles; check every section against production in read-only use first.
- Runbook `docs/runbook.md`: key rotation, an admin who lost their phone (the Owner or an Admin resets their two-factor in Admins; if the Owner is locked out, an Admin resets the Owner's two-factor only through the server-side recovery script, documented, run by whoever controls the production environment), incident steps (kill switch first, then investigate), monthly cost close (enter invoices, review calibration, P&L).
- Keep deployment protection on production; consider Vercel's IP allow-listing or a VPN if the team grows.

---

# Part C — Traceability

| `ADMIN_CONSOLE.md` | What | Step |
|---|---|---|
| §1 | Clear a payment dispute | 5.1 |
| §2 | Dispute evidence | 5.4 |
| §3 | Add or remove credits | 5.2 |
| §4 | Billing events inbox and re-run | 5.3 |
| §5 | Subscription lookup and actions | 4.1, 5.1 |
| §6 | Refund decisions | 5.1 |
| §7 | Credit grants overview | 5.2 |
| §8 | Collaborator-limit grace periods | 4.6 |
| §9 | Reset the username-change limit | 4.2 |
| §10 | Blocked sign-up email domains | 4.7 |
| §11 | Support tickets | 4.5 |
| §12 | Change a customer's plan by hand | 5.1 |
| §13 | Checkout and activation troubleshooting | 5.3 |
| §14 | Suspend an account, freeze its credits | 4.1, 4.2 |
| §15 | Account access recovery | 4.1, 4.3 |
| §16 | A person's usage and credit history | 5.2 (costs: 3.3) |
| §17 | Read-aloud audio cache | 6.5 |
| §18 | Account deletions | 4.4 |
| §19 | Data exports | 4.4 |
| §20 | Two-factor reset | 4.1, 4.2 |
| §21 | Metrics, alerts and drills | 6.2, 6.3 (costs: 3.3, 3.5) |
| §22 | Background jobs | 6.4 |
| §23 | Subscriptions out of step with Creem | 5.5 |
| §24 | Rename a reserved username | 4.2 |
| §25 | Feature switches and the AI kill switch | 6.1 |
| (new) | Per-call provider cost vs Klecx charge, P&L, calibration | 3.1–3.5 |
| (new) | Admin roles and permissions | 1.3 (enforced in Klecx: 2.1) |

---

# Part D — Decisions

Answered by the owner on 2026-11-30 (also in `CLAUDE.md`, "Key decisions"):

1. **Domains:** `backoffice.klecx.com` (production) and `backoffice-dev.klecx.com` (preview).
2. **Admin sign-in:** email + password (+ mandatory TOTP). Limiting staff to company email domains comes later, through `ALLOWED_ADMIN_EMAIL_DOMAINS` (Step 1.2), without a code change.
3. **Large credit adjustments:** **four eyes**: a second staff member approves (A3, Step 1.3, Step 5.2).
4. **Creem fees:** 3.9 % + $0.40 per payment (the default in cost settings, Step 3.4; replaced by real fees when Creem reports them).
5. **Cloudinary usage API:** yes, with a separate **read-only** key (Step 3.4).
6. **IP addresses:** never shown by default; shown for one person for 1 hour after the **Owner or an Admin** approves a reveal request (A3), audited in both apps.
7. **Per-call cost rows:** **not shown in the backoffice** (recommendation accepted by default; the owner can change it). Aggregates per day × kind × model × plan and per account per day answer every cost question in this guide, including "why did this account cost so much on Tuesday". Klecx keeps the per-call rows (`ai_cost_records`, numbers only, no content) so totals can be recomputed and an engineer can investigate a pricing bug with database access. If a real need appears later, add a restricted, four-eyes "anomaly drill-down" listing one account's calls for one day as numbers only (tokens, cost, credits, kind, model), never content; it needs no schema change.
8. **Language:** English only.

Still open: none. Add new questions here with a recommendation when a step finds one.
