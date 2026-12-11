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
  "/admin/connection": "settings.manage",
  "/costs": "costs.read",
  "/costs/explorer": "costs.read",
  "/costs/plans": "costs.read",
  "/costs/top-accounts": "costs.accounts",
  // API routes (app/api/…/route.ts).
  "/api/audit/export": "admins.read",
  "/api/costs/export": "costs.read",
};
