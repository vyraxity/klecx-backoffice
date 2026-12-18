import type { Permission } from "@/lib/permissions/catalog";

/**
 * The Klecx admin routes this backoffice calls, with the permission each one
 * needs (guide A2, Step 2.2). It mirrors Klecx's `server/admin/routes.ts`.
 *
 * - The Klecx client (`server/klecx/client.ts`) only calls a route listed here,
 *   and refuses it **before sending** when the admin lacks its permission
 *   (Klecx checks again: defence in depth).
 * - The contract check (`lib/klecx/contract.ts`: the connection page and
 *   `__tests__/klecx-contract.test.ts`) fails when Klecx doesn't serve one of
 *   these routes with the same permission.
 *
 * A step that starts using a new Klecx route adds it here (after Klecx's PR).
 * `permission: null` = any valid token.
 */
export type KlecxMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type KlecxRoute = {
  method: KlecxMethod;
  /** The URL pattern, `:name` for a path parameter (as Klecx's `meta` lists it). */
  path: string;
  permission: Permission | null;
};

export const KLECX_ROUTES: readonly KlecxRoute[] = [
  { method: "GET", path: "/api/v1/admin/meta", permission: null },
  // Step 4.1 — find a person and the account page. `users/search` comes before
  // `users/:id`: `findKlecxRoute()` takes the first pattern that fits.
  {
    method: "GET",
    path: "/api/v1/admin/users/search",
    permission: "users.read",
  },
  // Step 4.2 (before `users/:id` for the same reason).
  {
    method: "GET",
    path: "/api/v1/admin/users/reserved-username-conflicts",
    permission: "users.read",
  },
  // Step 4.4 (before `users/:id`, like Klecx's list).
  {
    method: "GET",
    path: "/api/v1/admin/users/purged",
    permission: "users.read",
  },
  { method: "GET", path: "/api/v1/admin/users/:id", permission: "users.read" },
  {
    method: "GET",
    path: "/api/v1/admin/users/:id/audit",
    permission: "users.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/users/:id/sign-in-ips",
    permission: "users.ip.request",
  },
  {
    method: "GET",
    path: "/api/v1/admin/users/:id/costs",
    permission: "costs.accounts",
  },
  // Step 5.2 — credits, history, usage and adjustments.
  { method: "GET", path: "/api/v1/admin/users/:id/credits", permission: "credits.read" },
  { method: "POST", path: "/api/v1/admin/users/:id/credits/adjust", permission: "credits.adjust" },
  { method: "GET", path: "/api/v1/admin/users/:id/credit-history", permission: "credits.read" },
  { method: "GET", path: "/api/v1/admin/users/:id/usage/summary", permission: "credits.read" },
  { method: "GET", path: "/api/v1/admin/users/:id/usage/timeseries", permission: "credits.read" },
  { method: "GET", path: "/api/v1/admin/users/:id/usage/by-member", permission: "credits.read" },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/suspend",
    permission: "users.moderate",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/unsuspend",
    permission: "users.moderate",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/freeze-credits",
    permission: "users.moderate",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/unfreeze-credits",
    permission: "users.moderate",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/reset-two-factor",
    permission: "users.security",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/purge-deleted",
    permission: "users.erase",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/reset-username-limit",
    permission: "users.profile",
  },
  // Step 4.2 — account actions.
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/revoke-sessions",
    permission: "users.security",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/rename-username",
    permission: "users.profile",
  },
  // Step 4.4.
  {
    method: "GET",
    path: "/api/v1/admin/deletions",
    permission: "users.deletion",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/restore",
    permission: "users.deletion",
  },
  {
    method: "GET",
    path: "/api/v1/admin/users/:id/exports",
    permission: "exports.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/exports/allow-extra",
    permission: "exports.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/exports/:id/rerun",
    permission: "exports.manage",
  },
  // Step 4.3 — account access recovery (the Recovery panel).
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/change-email",
    permission: "users.security",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/send-password-link",
    permission: "users.security",
  },
  {
    method: "DELETE",
    path: "/api/v1/admin/users/:id/sign-in-methods/:provider",
    permission: "users.security",
  },
  {
    method: "GET",
    path: "/api/v1/admin/features",
    permission: "features.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/features/history",
    permission: "features.read",
  },
  {
    method: "PUT",
    path: "/api/v1/admin/features/:key",
    permission: "features.manage",
  },
  // Step 6.4: background jobs.
  { method: "GET", path: "/api/v1/admin/jobs", permission: "jobs.read" },
  {
    method: "GET",
    path: "/api/v1/admin/jobs/:job/runs",
    permission: "jobs.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/jobs/:job/run",
    permission: "jobs.run",
  },
  { method: "GET", path: "/api/v1/admin/alerts", permission: "alerts.read" },
  {
    method: "POST",
    path: "/api/v1/admin/alerts/run",
    permission: "alerts.manage",
  },
  // Step 6.3 — the alerts inbox.
  {
    method: "POST",
    path: "/api/v1/admin/alerts/:id/acknowledge",
    permission: "alerts.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/alerts/:id/snooze",
    permission: "alerts.manage",
  },
  { method: "GET", path: "/api/v1/admin/metrics", permission: "metrics.read" },
  // Step 6.2 — per-person plan-limit hits.
  {
    method: "GET",
    path: "/api/v1/admin/limit-hits",
    permission: "metrics.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/monitoring/test-error",
    permission: "alerts.manage",
  },
  // Step 3.5 — editable monitoring alert thresholds and AI monthly budget.
  {
    method: "GET",
    path: "/api/v1/admin/monitoring/thresholds",
    permission: "alerts.read",
  },
  {
    method: "PUT",
    path: "/api/v1/admin/monitoring/thresholds",
    permission: "alerts.manage",
  },
  {
    method: "GET",
    path: "/api/v1/admin/costs/budget",
    permission: "costs.read",
  },
  {
    method: "PUT",
    path: "/api/v1/admin/costs/budget",
    permission: "costs.manage",
  },
  // Costs: Step 3.4 (Monthly P&L, Vendors & invoices) and Step 3.3 (dashboards).
  {
    method: "GET",
    path: "/api/v1/admin/costs/summary",
    permission: "costs.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/costs/timeseries",
    permission: "costs.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/costs/breakdown",
    permission: "costs.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/costs/unit-economics",
    permission: "costs.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/costs/top-accounts",
    permission: "costs.accounts",
  },
  {
    method: "GET",
    path: "/api/v1/admin/usage/snapshot",
    permission: "costs.read",
  },
  // Step 4.5 — support tickets.
  {
    method: "GET",
    path: "/api/v1/admin/support-tickets",
    permission: "support.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/support-tickets/:id",
    permission: "support.read",
  },
  {
    method: "PATCH",
    path: "/api/v1/admin/support-tickets/:id",
    permission: "support.manage",
  },
  // Step 4.6 — collaborator-limit grace periods.
  {
    method: "GET",
    path: "/api/v1/admin/member-limit-graces",
    permission: "users.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/member-limit-grace/extend",
    permission: "collaborators.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/member-limit-grace/restore",
    permission: "collaborators.manage",
  },
  // Step 5.1 — subscriptions and their actions.
  {
    method: "GET",
    path: "/api/v1/admin/users/:id/subscription",
    permission: "billing.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/subscriptions",
    permission: "billing.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/subscriptions/:id/cancel",
    permission: "billing.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/subscriptions/:id/change-plan",
    permission: "billing.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/subscriptions/:id/clear-dispute",
    permission: "billing.manage",
  },
  // Step 5.4 — dispute evidence pack.
  {
    method: "GET",
    path: "/api/v1/admin/subscriptions/:id/dispute-evidence",
    permission: "billing.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/refund-approvals",
    permission: "billing.manage",
  },
  // Step 5.3 — billing events inbox, re-run, checkouts.
  {
    method: "GET",
    path: "/api/v1/admin/billing-events",
    permission: "billing.read",
  },
  {
    method: "GET",
    path: "/api/v1/admin/billing-events/:id",
    permission: "billing.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/billing-events/:id/rerun",
    permission: "billing.manage",
  },
  {
    method: "GET",
    path: "/api/v1/admin/users/:id/checkouts",
    permission: "billing.read",
  },
  // Step 5.5 — subscriptions out of step with Creem.
  {
    method: "GET",
    path: "/api/v1/admin/billing-drifts",
    permission: "billing.read",
  },
  {
    method: "POST",
    path: "/api/v1/admin/billing-drifts/:id/resync",
    permission: "billing.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/billing-drifts/:id/dismiss",
    permission: "billing.manage",
  },
  // Step 4.7 — blocked sign-up email domains.
  {
    method: "GET",
    path: "/api/v1/admin/blocked-domains",
    permission: "signups.manage",
  },
  {
    method: "POST",
    path: "/api/v1/admin/blocked-domains",
    permission: "signups.manage",
  },
  {
    method: "DELETE",
    path: "/api/v1/admin/blocked-domains",
    permission: "signups.manage",
  },
  // Step 6.5 — read-aloud audio cache.
  {
    method: "GET",
    path: "/api/v1/admin/speech-cache",
    permission: "speech.manage",
  },
  {
    method: "DELETE",
    path: "/api/v1/admin/speech-cache/:key",
    permission: "speech.manage",
  },
];

/** `/api/v1/admin/users/:id/suspend` → a RegExp matching one concrete path. */
export function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .split("/")
    .map((seg) =>
      seg.startsWith(":")
        ? "([^/]+)"
        : seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    )
    .join("/");
  return new RegExp(`^${escaped}$`);
}

/** The listed route a concrete request (path without the query) belongs to, if any. */
export function findKlecxRoute(
  method: string,
  pathname: string
): KlecxRoute | undefined {
  return KLECX_ROUTES.find(
    (r) => r.method === method && patternToRegExp(r.path).test(pathname)
  );
}
