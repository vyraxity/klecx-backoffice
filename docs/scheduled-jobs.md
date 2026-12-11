# Scheduled jobs (backoffice)

Chosen in Step 3.4: **Vercel Cron**, daily. Reused by later steps that need a
backoffice job (e.g. Step 4.4's note clean-up): add the path to `vercel.json`
and to `CRON_ROUTES` (`lib/permissions/routes.ts`), and start the route with
`if (!isCronAuthorized(request.headers)) return …401` (`server/cron.ts`).

| Path | Schedule (UTC) | What it does |
|---|---|---|
| `/api/cron/cloudinary-usage` | `17 4 * * *` (daily ~04:17) | Reads Cloudinary's usage (`CLOUDINARY_USAGE_*`), keeps the day's numbers in `cloudinary_usage_daily` and updates the month's Cloudinary estimate in `cost_entries` (source `cloudinary_usage`). Skips quietly when not configured. |

**How it's called.** Vercel calls each path with `GET` and
`Authorization: Bearer <CRON_SECRET>` when the project has a `CRON_SECRET`
environment variable. Without `CRON_SECRET` every `/api/cron/*` call answers
401. Crons run only on **production** deployments on Vercel (not on preview
deployments); on Hobby they run once a day at most, at some time within the
hour given. Preview (`backoffice-dev.klecx.com`) therefore needs a manual
run: Costs → Vendors & invoices → Cloudinary → **Fetch usage now**
(`costs.manage`, audited), or

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://backoffice-dev.klecx.com/api/cron/cloudinary-usage
```

Answers are counts and codes only (`{ status, day, month, estimateMicroUsd, basis }`),
and every run writes an audit row (`cost.cloudinary_usage_recorded`, `adminId` null for the cron).
