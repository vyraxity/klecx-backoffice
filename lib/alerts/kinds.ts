import type { Permission } from "@/lib/permissions/catalog";
import { personPath } from "@/lib/routes/people";

/**
 * Backoffice Step 3.5 — registry of Klecx monitoring alert kinds, used by
 * Operations → Alerts (Step 6.3). A key Klecx adds before this registry knows
 * it still shows, with Klecx's `kind` as its label.
 *
 * Each entry maps a Klecx alert key prefix / `kind` to its display label,
 * description, default severity, category, and links to the relevant account,
 * cost view, or feature switches page.
 */

export type AlertSeverity = "critical" | "warning";

export type AlertCategory =
  | "cost"
  | "provider"
  | "billing"
  | "jobs"
  | "usage"
  | "database";

export type AlertLink = {
  href: string;
  label: string;
  /** Permission needed to open the target page (Step 6.3 can filter links by it). */
  permission?: Permission;
};

export type AlertValues = Record<string, string | number>;

export type AlertKindDefinition = {
  /** Key prefix in Klecx's `monitoring_alerts.key` (before any `:<id>` suffix). */
  keyPrefix: string;
  /** `kind` value from Klecx's `server/monitoring/alerts.ts`. */
  kind: string;
  /** Short human-readable title. */
  label: string;
  /** Plain-English explanation of what triggered the alert. */
  description: string;
  /** Default severity for this alert. */
  severity: AlertSeverity;
  /** Grouping category for filters in the Alerts inbox. */
  category: AlertCategory;
  /** Links to the account, cost view, or feature switches relevant to this alert. */
  links: (values: AlertValues) => AlertLink[];
};

function accountIdFrom(values: AlertValues): string | null {
  const raw = values.userId;
  if (typeof raw === "string" && raw.trim().length > 0) return raw.trim();
  return null;
}

/** Operations → Jobs (Step 6.4). */
const JOBS_LINKS: AlertLink[] = [
  { href: "/operations/jobs", label: "Background jobs", permission: "jobs.read" },
];

export const ALERT_KIND_LIST: readonly AlertKindDefinition[] = [
  // ── Step 3.5 cost alerts ──────────────────────────────────────────────────
  {
    keyPrefix: "cost_daily_spike",
    kind: "costDailySpike",
    label: "Daily AI cost spike",
    description:
      "Today's AI provider cost exceeded the configured multiple of the 14-day daily average.",
    severity: "warning",
    category: "cost",
    links: () => [
      { href: "/costs", label: "Cost summary", permission: "costs.read" },
      {
        href: "/costs/explorer",
        label: "Cost explorer",
        permission: "costs.read",
      },
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },
  {
    keyPrefix: "account_cost_spike",
    kind: "accountCostSpike",
    label: "Account daily cost spike",
    description:
      "One account's AI provider cost today exceeded the per-account threshold or its plan's monthly price.",
    severity: "warning",
    category: "cost",
    links: (values) => {
      const userId = accountIdFrom(values);
      const links: AlertLink[] = [];
      if (userId) {
        links.push(
          {
            href: personPath(userId, "costs"),
            label: "Account costs",
            permission: "costs.accounts",
          },
          {
            href: personPath(userId),
            label: "Account",
            permission: "users.read",
          }
        );
      }
      links.push({
        href: "/costs/top-accounts",
        label: "Top accounts",
        permission: "costs.accounts",
      });
      return links;
    },
  },
  {
    keyPrefix: "plan_margin_negative",
    kind: "planMarginNegative",
    label: "Negative plan margin",
    description:
      "A paid plan's 7-day realized value fell below its AI provider cost.",
    severity: "warning",
    category: "cost",
    links: () => [
      { href: "/costs/plans", label: "Plans margin", permission: "costs.read" },
      {
        href: "/costs/explorer",
        label: "Cost explorer",
        permission: "costs.read",
      },
    ],
  },
  {
    keyPrefix: "budget_exceeded",
    kind: "budgetExceeded",
    label: "Monthly AI budget exceeded",
    description:
      "Month-to-date AI provider cost exceeded the monthly budget set in Costs → Budgets.",
    severity: "warning",
    category: "cost",
    links: () => [
      { href: "/costs/budgets", label: "Budgets", permission: "costs.manage" },
      { href: "/costs", label: "Cost summary", permission: "costs.read" },
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },

  // ── Existing Step 10.2 / 10.3 Klecx alerts ────────────────────────────────
  {
    keyPrefix: "account_cost",
    kind: "accountCost",
    label: "High 24h account cost",
    description:
      "One account's AI provider cost in the last 24 hours exceeded its plan threshold.",
    severity: "warning",
    category: "cost",
    links: (values) => {
      const userId = accountIdFrom(values);
      const links: AlertLink[] = [];
      if (userId) {
        links.push(
          {
            href: personPath(userId, "costs"),
            label: "Account costs",
            permission: "costs.accounts",
          },
          {
            href: personPath(userId),
            label: "Account",
            permission: "users.read",
          }
        );
      }
      links.push({
        href: "/costs/top-accounts",
        label: "Top accounts",
        permission: "costs.accounts",
      });
      return links;
    },
  },
  {
    keyPrefix: "cost_vs_revenue",
    kind: "costVsRevenue",
    label: "AI cost vs revenue",
    description:
      "24-hour AI provider cost exceeded the configured share of average daily revenue.",
    severity: "warning",
    category: "cost",
    links: () => [
      { href: "/costs", label: "Cost summary", permission: "costs.read" },
      { href: "/costs/pnl", label: "Monthly P&L", permission: "costs.read" },
    ],
  },
  {
    keyPrefix: "provider_errors",
    kind: "providerErrors",
    label: "AI provider error rate",
    description:
      "AI provider failures exceeded the configured share of recent requests.",
    severity: "critical",
    category: "provider",
    links: () => [
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },
  {
    keyPrefix: "provider_auth",
    kind: "providerAuth",
    label: "AI provider authentication error",
    description: "The AI provider refused the API key in the last hour.",
    severity: "critical",
    category: "provider",
    links: () => [
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },
  {
    keyPrefix: "provider_quota",
    kind: "providerQuota",
    label: "AI provider quota / rate limit",
    description:
      "The AI provider rate-limited or quota-refused multiple requests in the last hour.",
    severity: "critical",
    category: "provider",
    links: () => [
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },
  {
    keyPrefix: "search_cap_near",
    kind: "searchCapNear",
    label: "Daily web search cap near",
    description:
      "Grounded web searches today approached the provider's 1,500 daily cap.",
    severity: "warning",
    category: "provider",
    links: () => [
      { href: "/costs", label: "Cost summary", permission: "costs.read" },
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },
  {
    keyPrefix: "search_cap_reached",
    kind: "searchCapReached",
    label: "Daily web search cap reached",
    description:
      "Grounded web searches reached the provider's daily cap until midnight UTC.",
    severity: "critical",
    category: "provider",
    links: () => [
      { href: "/costs", label: "Cost summary", permission: "costs.read" },
      {
        href: "/operations/features",
        label: "Feature switches",
        permission: "features.read",
      },
    ],
  },
  {
    keyPrefix: "webhook_failures",
    kind: "webhookFailures",
    label: "Billing webhook failures",
    description: "Creem webhook events failed or stayed unprocessed.",
    severity: "critical",
    category: "billing",
    links: () => [
      { href: "/billing/events", label: "Events inbox", permission: "billing.read" },
    ],
  },
  {
    keyPrefix: "billing_drift",
    kind: "billingDrift",
    label: "Subscription billing drift",
    description:
      "Reconciliation found subscriptions out of step with the billing provider.",
    severity: "warning",
    category: "billing",
    links: () => [
      { href: "/billing/drift", label: "Drift", permission: "billing.read" },
    ],
  },
  {
    keyPrefix: "limit_abuse",
    kind: "limitAbuse",
    label: "Repeated plan limit hits",
    description:
      "An account hit a plan limit on multiple days in the last week.",
    severity: "warning",
    category: "usage",
    links: (values) => {
      const userId = accountIdFrom(values);
      return userId
        ? [
            { href: personPath(userId), label: "Account", permission: "users.read" },
            // Step 6.2: the person's plan-limit hits in Operations → Metrics.
            {
              href: `/operations/metrics?userId=${encodeURIComponent(userId)}`,
              label: "Plan-limit hits",
              permission: "metrics.read",
            },
          ]
        : [];
    },
  },
  {
    keyPrefix: "stuck_generations",
    kind: "stuckGenerations",
    label: "Stuck AI generations",
    description:
      "AI generations stayed in RUNNING past the stuck threshold.",
    severity: "warning",
    category: "jobs",
    links: () => JOBS_LINKS,
  },
  {
    keyPrefix: "job_failed",
    kind: "jobFailed",
    label: "Background job failed",
    description: "A scheduled background job failed on its last run.",
    severity: "warning",
    category: "jobs",
    links: () => JOBS_LINKS,
  },
  {
    keyPrefix: "job_stuck",
    kind: "jobStuck",
    label: "Background job stuck",
    description: "A scheduled background job stayed RUNNING past its limit.",
    severity: "warning",
    category: "jobs",
    links: () => JOBS_LINKS,
  },
  {
    keyPrefix: "job_overdue",
    kind: "jobOverdue",
    label: "Background job overdue",
    description: "A scheduled background job has not succeeded recently.",
    severity: "critical",
    category: "jobs",
    links: () => JOBS_LINKS,
  },
  {
    keyPrefix: "db_connections",
    kind: "dbConnections",
    label: "Database connections near limit",
    description:
      "Active PostgreSQL connections approached max_connections.",
    severity: "critical",
    category: "database",
    links: () => [],
  },
];

/** Indexed by `keyPrefix` (e.g. `cost_daily_spike`, `account_cost_spike`). */
export const ALERT_KINDS: Readonly<Record<string, AlertKindDefinition>> =
  Object.fromEntries(ALERT_KIND_LIST.map((d) => [d.keyPrefix, d]));

const BY_KIND = new Map<string, AlertKindDefinition>(
  ALERT_KIND_LIST.map((d) => [d.kind, d])
);

/**
 * Resolves an alert definition from either a Klecx alert `key` (such as
 * `"account_cost_spike:usr_123"` or `"budget_exceeded"`) or its camelCase
 * `kind` (`"accountCostSpike"`, `"budgetExceeded"`).
 */
export function getAlertKind(keyOrKind: string): AlertKindDefinition | null {
  const byKind = BY_KIND.get(keyOrKind);
  if (byKind) return byKind;
  if (keyOrKind in ALERT_KINDS) return ALERT_KINDS[keyOrKind] ?? null;
  const prefix = keyOrKind.split(":")[0];
  if (prefix && prefix in ALERT_KINDS) return ALERT_KINDS[prefix] ?? null;
  return null;
}

/**
 * Returns the action links for an alert (account, cost view, feature switches).
 * When `permissions` is provided, links the admin lacks permission for are omitted.
 */
export function resolveAlertLinks(
  keyOrKind: string,
  values: AlertValues = {},
  permissions?: ReadonlySet<string>
): AlertLink[] {
  const def = getAlertKind(keyOrKind);
  if (!def) return [];
  const all = def.links(values);
  if (!permissions) return all;
  return all.filter((l) => !l.permission || permissions.has(l.permission));
}
