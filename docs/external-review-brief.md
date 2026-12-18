# External security review — brief for the reviewer

Prepared in Step 7.1 (2026-12-18) for the owner to send to an outside reviewer (ideally the same person as Klecx's own review, Klecx `docs/security-review.md` G2). It says what to look at, how to get access, and the rules. Nothing in it is secret: send the credentials separately.

## What the system is

- **Klecx** (`vyraxity/klecx`) is an AI workspace app (Next.js 16, Prisma 7 + PostgreSQL, Better Auth).
- **Klecx Backoffice** (`vyraxity/klecx-backoffice`) is the internal staff console. It has its own app and database and **never** connects to Klecx's database: every read and change goes through Klecx's `/api/v1/admin/*` routes, each call signed by the backoffice with a short-lived Ed25519 token.
- Design: `Klecx_Backoffice_Implementation_Guide.md` Part A (A2 the token bridge, A3 staff accounts, roles and four eyes, A4 privacy), Klecx's `docs/admin-api.md` (the token contract and every admin route), and this repository's `docs/security.md` (what was checked and how).

## In scope

1. **The token bridge** (`server/klecx/token.ts`, `server/klecx/client.ts` here; `server/http/admin-token.ts`, `server/http/route.ts`, `server/admin/*` in Klecx). Can a token be forged, replayed, used for another method, path, query or body, another environment (audience), or kept beyond its 60 seconds? Can the special claims be obtained or misused: `ipSubject` + `approvalId` (seeing a person's sign-in IP addresses), `credits` + `approvalId` (credit adjustments above a staff member's limit)? Can anything reach `/api/v1/admin/*` without a token in production?
2. **Credit and billing actions**: credit adjustments and the four-eyes approval (request → approve by someone else → run once within 24 h; Klecx re-checks the limits), subscription cancel / change plan / clear dispute / refund approval, re-running a billing event (including "re-run for a person"), re-syncing a subscription from Creem, dismissing a drift. Can money or credits be moved twice, above a limit, without the approval, or by someone without the permission?
3. **Staff accounts**: invitations, password + TOTP sign-in, the 7-day remembered device, step-up codes, sessions (30 min idle, 8 h), roles and permissions, the single Owner and ownership transfer. Can a staff member raise their own permissions, act on the Owner, approve their own request, or skip a step-up?
4. **Privacy**: can the backoffice obtain what Klecx users wrote (prompts, answers, documents, notes, workspace titles), a person's personal details without `users.pii`, or IP addresses without an approved reveal?

## Out of scope

- Klecx's own user-facing app beyond its admin API (covered by Klecx's G2 review).
- Denial of service and load testing; social engineering; Vercel, Upstash, Creem, Cloudinary or Resend themselves.

## Access and environment

- **Preview only:** backoffice `https://backoffice-dev.klecx.com`, Klecx `https://dev.klecx.com` (test mode, no real customers, no real payments). Never production.
- The owner invites the reviewer as staff with one role at a time (start with **Support**, then **Billing**; the Owner role only when testing ownership, on a separate account), and creates a few Klecx test accounts to act on.
- The source code is public on GitHub (both repositories); reading it is encouraged.
- The reviewer receives no signing keys or environment variables. Finding a way to obtain them is a finding.

## Rules

- Test accounts and preview only; don't touch other people's data, don't degrade the service for others.
- Stop and report at once if you reach real personal data or a secret; don't use it further.
- Findings go to the owner privately (Klecx's Acceptable Use Policy, "Reporting security issues": acknowledgement within 3 business days; good-faith research isn't pursued).

## What to send back

For each finding: what, where (URL or file and line), steps to reproduce, impact, and a suggested fix. Also list what you tried that held, so the owner can record it in `docs/security.md` (item G1).
