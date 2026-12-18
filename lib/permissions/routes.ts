import type { Permission } from "@/lib/permissions/catalog";

/**
 * Every console page and backoffice API route, with the permission it needs
 * (guide A7 rule 1). A page needing any one of several permissions lists them
 * all. `null` = any signed-in staff member (pages that show only one's own
 * things). `__tests__/step-1-3-route-permissions.test.ts` fails when a page or
 * route file isn't listed here, or doesn't check the permission listed.
 *
 * Server actions call services that check their own permission; their test
 * lists them too.
 */
export const ROUTE_PERMISSIONS: Record<
  string,
  Permission | readonly Permission[] | null
> = {
  // Pages (app/(console)/…/page.tsx), by URL.
  "/": null,
  "/account": null,
  "/forbidden": null,
  "/admins": "admins.read",
  "/admins/invite": "admins.manage",
  "/admins/[id]": "admins.read",
  "/roles": "admins.read",
  "/roles/new": "admins.manage",
  "/roles/[id]": "admins.read",
  "/audit": "admins.read",
  // Every signed-in admin sees their own requests; deciding needs approvals.decide (checked by the service).
  "/approvals": null,
  "/operations/features": "features.read",
  // Step 6.5: read-aloud cache.
  "/operations/speech-cache": "speech.manage",
  // Step 6.2: metrics dashboards.
  "/operations/metrics": "metrics.read",
  // Step 6.3.
  "/operations/alerts": "alerts.read",
  "/operations/alerts/thresholds": "alerts.read",
  // Step 6.4: background jobs.
  "/operations/jobs": "jobs.read",
  "/operations/jobs/[job]": "jobs.read",
  "/admin/connection": "settings.manage",
  // Step 4.1: people. The person layout needs users.read or costs.accounts;
  // each tab checks its own permission.
  "/people": "users.read",
  // Step 4.2.
  "/people/reserved-usernames": "users.read",
  "/people/[userId]": "users.read",
  "/people/[userId]/costs": "costs.accounts",
  "/people/[userId]/audit": "users.read",
  // Step 4.4.
  "/people/deletions": "users.deletion",
  "/people/[userId]/exports": "exports.manage",
  // Step 4.6.
  "/people/member-limit-graces": "users.read",
  // Step 4.7.
  "/people/blocked-domains": "signups.manage",
  // Step 4.5: support.
  "/people/[userId]/support": "support.read",
  "/support": "support.read",
  "/support/[ticketId]": "support.read",
  // Step 5.1: subscriptions.
  "/people/[userId]/billing": "billing.read",
  "/billing/disputes": "billing.read",
  // Step 5.3: billing events.
  "/billing/events": "billing.read",
  "/billing/events/[eventId]": "billing.read",
  // Step 5.5: billing drifts.
  "/billing/drift": "billing.read",
  // Step 5.2: credits.
  "/people/[userId]/credits": "credits.read",
  "/billing/adjustments": "credits.read",
  // Costs (Step 3.4).
  "/costs/pnl": "costs.read",
  "/costs/vendors": "costs.manage",
  "/costs/vendors/[key]": "costs.manage",
  "/costs/settings": "costs.manage",
  // Costs (Step 3.5).
  "/costs/budgets": "costs.manage",
  // Costs (Step 3.3).
  "/costs": "costs.read",
  "/costs/explorer": "costs.read",
  "/costs/plans": "costs.read",
  "/costs/top-accounts": "costs.accounts",
  // API routes (app/api/…/route.ts).
  "/api/audit/export": "admins.read",
  "/api/costs/export": "costs.read",
  "/api/people/[userId]/credit-history": "credits.read",
  "/api/subscriptions/[id]/dispute-evidence": "billing.read",
};

/**
 * Scheduled-job routes (`app/api/cron/…/route.ts`, Step 3.4). They have no
 * admin session: Vercel Cron calls them with `Authorization: Bearer
 * <CRON_SECRET>`, checked by `isCronAuthorized()` (`server/cron.ts`), and they
 * answer counts and codes only. The route-permission test checks each one.
 */
export const CRON_ROUTES: readonly string[] = [
  "/api/cron/cloudinary-usage",
  // Step 4.4: notes about erased accounts.
  "/api/cron/erased-notes",
];
