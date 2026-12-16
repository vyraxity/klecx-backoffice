# Scheduled jobs (backoffice)

Chosen in Step 3.4: **Vercel Cron**, daily. Reused by later steps that need a
backoffice job (e.g. Step 4.4's note clean-up): add the path to `vercel.json`
and to `CRON_ROUTES` (`lib/permissions/routes.ts`), and start the route with
`if (!isCronAuthorized(request.headers)) return …401` (`server/cron.ts`).

| Path | Schedule (UTC) | What it does |
|---|---|---|
| `/api/cron/cloudinary-usage` | `17 4 * * *` (daily ~04:17) | Reads Cloudinary's usage (`CLOUDINARY_USAGE_*`), keeps the day's numbers in `cloudinary_usage_daily` and updates the month's Cloudinary estimate in `cost_entries` (source `cloudinary_usage`). Skips quietly when not configured. |
| `/api/cron/erased-notes` | `41 4 * * *` (daily ~04:41) | Step 4.4: asks Klecx which accounts were erased since the last successful run (`GET /api/v1/admin/users/purged?since=`, read-only system client, `sub: "system"`) and deletes this app's `user_notes` about them. Audited as the system: `user_note.erased` per person, `user_notes.erased_cleanup` per run (its `until`, minus a day of overlap, is where the next run starts). Skips when Klecx isn't configured. On preview (no crons), **Erase now** on People → Deletions deletes the person's notes at once; or run it by hand with the `curl` below and the path `/api/cron/erased-notes`. |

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
