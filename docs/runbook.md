# Klecx Backoffice — runbook

What to do, step by step, for the things that don't happen every day: going live, a lost phone, a locked-out or unreachable Owner, a key to rotate, an incident, and the monthly cost close. Guide Step 7.3. Keep it current: a step that changes one of these procedures updates this file in the same PR.

**Never paste a secret in chat, an issue, a PR or this file.** Secrets go only into Vercel's environment settings (and `.env.local` on your own machine). Scripts that need a database URL read it from your shell; close the terminal afterwards.

---

## 1. Going live (production)

Production = the `main` branch of `vyraxity/klecx-backoffice` at `https://backoffice.klecx.com`, managing Klecx production at `https://klecx.com`. Preview (`dev`, `backoffice-dev.klecx.com` → `dev.klecx.com`) is set up the same way and stays as it is.

**Before you start:** Klecx production must be running a version that has the admin API (Klecx `dev` merged into its production branch). Until then the backoffice can go up, but **Admin → Connection** says "unreachable" and every Klecx screen shows an error. The external review (`docs/security.md` G1) should be done.

1. **Database.** Create a new, empty Postgres database for the backoffice's production (same provider as preview is fine, but **a separate database**: never preview's, never Klecx's). Keep its connection string (and a direct, non-pooled one if the provider gives a pooled URL).
2. **Signing key pair (new, never preview's).** In a terminal, in the **Klecx** repository: `node scripts/generate-signing-key.mjs production`. It prints `BACKOFFICE_KEY_ID`, `BACKOFFICE_SIGNING_KEY` and `BACKOFFICE_PUBLIC_KEYS`. Leave the terminal open until steps 3 and 4 are done, then clear it (`clear`, close the window).
3. **Backoffice production variables.** Vercel → project `klecx-backoffice` → Settings → Environment Variables → environment **Production** only:

   | Variable | Value |
   |---|---|
   | `APP_ENV` | `production` |
   | `APP_URL` | `https://backoffice.klecx.com` |
   | `DATABASE_URL` (+ `DIRECT_URL` if pooled) | the new database from step 1 |
   | `BETTER_AUTH_SECRET` | new: `openssl rand -base64 32` (not preview's) |
   | `RESEND_API_KEY`, `EMAIL_FROM` | Resend key; sender on a verified domain, e.g. `Klecx Backoffice <backoffice@klecx.com>` |
   | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | production Upstash database (Klecx production's is fine: keys are prefixed `backoffice:production:`) |
   | `ALLOWED_ADMIN_EMAIL_DOMAINS` | optional, e.g. your company domain(s) |
   | `KLECX_API_URL` | `https://klecx.com` |
   | `KLECX_AUDIENCE` | `klecx-production` |
   | `BACKOFFICE_KEY_ID`, `BACKOFFICE_SIGNING_KEY` | from step 2 |
   | `KLECX_PROTECTION_BYPASS` | only while Klecx production has deployment protection on: Klecx project → Settings → Deployment Protection → Protection Bypass for Automation |
   | `CRON_SECRET` | new: `openssl rand -base64 24` |
   | `CLOUDINARY_USAGE_CLOUD_NAME`, `_API_KEY`, `_API_SECRET` | optional: Klecx **production**'s cloud, a read-only key used only for usage |

   Don't set `KLECX_FAKE` (refused outside local).
4. **Klecx production variables.** Vercel → the **Klecx** project → Settings → Environment Variables → **Production** only: `BACKOFFICE_PUBLIC_KEYS` (the printed array) and `BACKOFFICE_AUDIENCE=klecx-production`. Klecx production also needs its Upstash variables (the token's single-use check fails closed without them). Redeploy Klecx production.
5. **Domain and protection.** Vercel → `klecx-backoffice` → Settings → Domains: add `backoffice.klecx.com` for Production (DNS as Vercel says). Settings → Deployment Protection: **Vercel Authentication**, scope **All Deployments** (free on every plan since 2026-09; it protects the production domain too). Every staff member then needs a Vercel account with access to the project, on top of their backoffice sign-in.
6. **Deploy.** Open a PR from `dev` into `main` and merge it. The production build migrates the new database (`scripts/migrate-on-build.mjs`). In the build log, check "All migrations have been successfully applied".
7. **Bootstrap the Owner.** On your machine, in the backoffice repository at `main`, with the **production** values in your shell only:

   ```bash
   DATABASE_URL='<production database URL>' APP_URL=https://backoffice.klecx.com npm run bootstrap:owner -- --email you@yourcompany.com
   ```

   Open the printed link within 48 hours, set your name and a password, set up two-factor and **save the backup codes somewhere safe outside your phone** (a password manager). Sign in: the badge says **PRODUCTION** (red).
8. **Connection.** Admin → Connection: **Connected**, `klecx-production`, Klecx's commit, contract check passing. If not, the page names the problem (most often a mismatched audience or key).
9. **Read-only check of every section** (before anyone changes anything): open Overview, People (search a test account), a person's tabs (Overview, Billing, Credits, Costs, Support, Exports, History), Support inbox, Billing (Events inbox, Disputes, Drift, Adjustments), Costs (Summary, Explorer, Plans, Top accounts, Monthly P&L, Vendors, Budgets, Settings), Operations (Feature switches, Alerts, Jobs, Metrics, Read-aloud cache), Approvals, Admins, Roles, Audit log. Every page loads with real numbers or an honest empty state; nothing says "not configured". Don't press any action button yet.
10. **Settings that need a decision:** Costs → Cost settings (Creem fee rate, default 3.9 % + $0.40), Costs → Budgets (monthly AI budget: saving it syncs to Klecx), Operations → Alerts → Thresholds.
11. **Invite the team.** Admins → Invite: one person at a time, the smallest role that does their job (Support, Billing, Trust & Safety, Operations, Finance; Admin only for whoever stands in for the Owner). At least **one other Admin**, so a lost phone of the Owner never leaves nobody able to manage staff. Each also needs Vercel access (step 5).
12. **Scheduled jobs.** The next day, check that the daily jobs ran: Audit log → filter `user_notes.erased_cleanup` (erased-notes job), and Costs → Vendors → Cloudinary (a new usage row, if configured). If nothing ran, check Vercel → `klecx-backoffice` → Settings → Cron Jobs.
13. **Close the security items:** `docs/security.md` G2 (production keys done), and re-run its checklist with the date.

## 2. A staff member lost their phone (or their authenticator app)

1. **Check who is asking**: a call or a message on a channel you know is theirs, not only an email (an email account can be taken over too).
2. If they still have their **backup codes**, they can keep signing in with them (two-factor page → "Use a backup code instead"; each works once), but they should still get a new authenticator: go on with step 3.
3. **The Owner or an Admin**: Admins → the person → **Reset two-factor**, with a reason that says how you checked ("Lost phone, confirmed by phone call"). It needs your own code. It removes their authenticator and backup codes, ends every session, forgets remembered devices and emails them. Their password stays.
4. They sign in with their password **right away**: the setup page asks for a new authenticator and shows new backup codes. (Until they do, the password alone reaches that setup page, which is why step 1 matters.)

Nobody can reset their own two-factor, and nobody can reset the Owner's in the console (Owner guard).

## 3. The Owner is locked out

The Owner lost their phone **and** their backup codes. Whoever controls the production environment (Vercel and the database), after checking it really is the Owner asking:

```bash
DATABASE_URL='<production database URL>' APP_ENV=production npm run reset:two-factor -- --email owner@yourcompany.com --reason "Lost phone and codes, confirmed by call"
```

It prints what it would do. Run it again with `--apply` added. The Owner signs in with their password and sets up two-factor again. The audit log records `admin.two_factor_reset` with no staff member and `by: script`. (The same script works for any staff member when nobody with `admins.manage` can sign in.)

## 4. The Owner is permanently unreachable

Ownership normally moves only by transfer (Admins → the person → Transfer ownership; both sides confirm with a code). If the Owner can never do that again (left, unreachable for good), the company decides who takes over: an **active Admin with two-factor set up**. Then whoever controls the production environment:

```bash
DATABASE_URL='<production database URL>' APP_ENV=production npm run recover:ownership -- --to new.owner@yourcompany.com --reason "Owner left on <date>; decided by <who>"
```

Check the printed plan, then run again with `--apply`. Like an accepted transfer: the new Owner gets the Owner role, the previous Owner becomes an Admin and is signed out everywhere, pending ownership offers are cancelled; audited `ownership.recovered`. The new Owner then disables the previous Owner's account in Admins if they won't be back.

## 5. A staff member forgot their password

1. **Check who is asking** (as in section 2).
2. **The Owner or an Admin**: Admins → the person → **Send a new password link**, with a reason. It needs your own code. The person gets an email with a link that works once, within 1 hour; a new link replaces the earlier one (5 an hour at most). The link is never shown to you.
3. They open it and set a new password (at least 12 characters, not one from a known breach). Every session ends, and they sign in with the new password **and their authenticator code**: two-factor stays, so the link alone signs nobody in. If they lost their phone too, also do section 2.

**The Owner forgot their password** (nobody can act on the Owner's account in the console), or nobody with `admins.manage` can sign in: whoever controls the environment, after checking who is asking, runs

```bash
DATABASE_URL='<production database URL>' APP_URL=https://backoffice.klecx.com npm run password:link -- --email owner@yourcompany.com --reason "Forgot password, confirmed by call"
```

and gives the printed link to the person directly (it works once, within 1 hour). Audited `admin.password_link_sent` with `by: script`.

## 6. A staff member leaves

Admins → the person → **Disable the account** (reason). Their sessions end at once; nothing is deleted and the audit log keeps their name. Remove their Vercel access too. If they knew a shared secret (they shouldn't), rotate it (section 7).

## 7. Rotating keys and secrets

Rotate on a schedule you choose (yearly is reasonable) and **at once** if a value may have leaked (a laptop lost, a value pasted somewhere, a person with access left on bad terms).

- **Klecx signing key** (`BACKOFFICE_SIGNING_KEY` / `BACKOFFICE_KEY_ID` here, `BACKOFFICE_PUBLIC_KEYS` in Klecx), no downtime:
  1. `node scripts/generate-signing-key.mjs production` in Klecx.
  2. Klecx production: **add** the new public JWK to the `BACKOFFICE_PUBLIC_KEYS` array (keep the old one). Redeploy Klecx.
  3. Backoffice production: replace `BACKOFFICE_SIGNING_KEY` and `BACKOFFICE_KEY_ID`. Redeploy. Admin → Connection shows the new key id and Connected.
  4. Klecx production: remove the old public JWK. Redeploy Klecx.
  If the private key leaked, do steps 1–4 without waiting, then look in Klecx's `audit_logs` for admin calls you don't recognise.
- **`BETTER_AUTH_SECRET`**: rotate it **only if it leaked**. Everyone is signed out and remembered devices are forgotten, and every two-factor secret becomes unreadable (Better Auth stores them encrypted with it), so **every staff member's two-factor must be reset**: first the Owner's with the script (section 3), then the Owner resets everyone else's in Admins (section 2). Replace the value, redeploy, then do the resets.
- **`CRON_SECRET`**: replace and redeploy (Vercel Cron sends the new one).
- **Resend, Upstash, Cloudinary usage key, `KLECX_PROTECTION_BYPASS`**: create the new value in that provider's dashboard, replace it in Vercel, redeploy, then delete the old one there.
- **Database password**: change it in the provider, update `DATABASE_URL` (+ `DIRECT_URL`), redeploy.

## 8. Incident: something is going wrong in Klecx

**Kill switch first, then investigate.**

1. **Stop the damage.** Operations → Feature switches: pause what is misbehaving. AI calls running up cost or answering badly → pause **ai** (code + typing "pause ai"). Abuse wave at sign-up → pause **signups**. Payments misbehaving → pause **checkout**. Effective within about 10 seconds in Klecx, no redeploy. Klecx's own `DISABLED_FEATURES` (Klecx's Vercel settings) is the fallback if the backoffice can't reach Klecx.
2. **Find out.** Operations → Alerts (what fired, since when), Operations → Jobs (stuck or failed jobs), Costs → Summary / Top accounts (a cost spike and who), Billing → Events inbox (webhooks that failed), Sentry for errors (request ids from the alert or an error page lead to both apps' logs and audit rows).
3. **Act on people** if one account is the cause: People → the person → Actions → Suspend or Freeze credits (reason).
4. **Resume** each switch when fixed, with a reason. Write what happened, when, and what changed in the incident's issue.
5. **A staff account may be compromised** (a sign-in alert email nobody recognises): Admins → the person → End all sessions, then Disable. Check Audit log filtered by that person. If they could reach secrets, rotate them (section 7).

## 9. Monthly cost close (first working days of the month)

1. **Enter last month's invoices**: Costs → Vendors & invoices → each vendor → Add an invoice (Vercel, the database, Upstash, Resend, Cloudinary, the AI provider, any other). Use the invoiced USD amount; for another currency also record the original amount.
2. **Check recurring costs** still in force (end the ones you cancelled).
3. **Review calibration**: Costs → Monthly P&L for last month with "calibrated" on. Each vendor's factor (invoiced ÷ estimate) close to 1 means the estimates are good; far from 1 means the estimate is off (check Cost settings and the provider price book in Klecx).
4. **Read the P&L**: revenue (ex tax, after estimated Creem fees), AI cost, other vendors, contribution. Compare with the previous month. Missing vendors are listed: enter them.
5. **Budgets**: Costs → Budgets: adjust next month's if needed (the AI budget syncs to Klecx's alert).
6. Export the CSV from Costs → Summary for the month if the accountant wants it.

## 10. Access to the backoffice

- Production stays behind Vercel's deployment protection (Vercel Authentication, All Deployments), so a stranger never reaches the sign-in page.
- If the team grows or works from fixed places, add an IP allow-list with a **Vercel Firewall custom rule** (available on every plan: deny requests whose IP isn't in your list) or put the backoffice behind a VPN. Vercel's "Trusted IPs" option itself is Enterprise only.
