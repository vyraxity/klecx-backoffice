import type { Permission } from "@/lib/permissions/catalog";

/**
 * The console's navigation, filtered by permission. Step 1.4's shell renders
 * it (sidebar groups Overview · People · Support · Billing · Costs ·
 * Operations · Admin); each later step adds its screens here. Only screens
 * that exist are listed (rule: a link exists only when its page works).
 */

export const NAV_GROUPS = [
  "Overview",
  "People",
  "Support",
  "Billing",
  "Costs",
  "Operations",
  "Admin",
] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export type NavIconName =
  | "layout-dashboard"
  | "users"
  | "life-buoy"
  | "credit-card"
  | "dollar-sign"
  | "bar-chart-3"
  | "layers"
  | "trophy"
  | "activity"
  | "check-circle"
  | "shield"
  | "key-round"
  | "scroll-text"
  | "plug"
  | "toggle-left"
  | "receipt"
  | "sliders"
  | "at-sign"
  | "user-x"
  | "clock"
  | "coins"
  | "ban"
  | "inbox"
  | "refresh-cw"
  | "target"
  | "volume-2"
  | "bell"
  | "timer";

export type NavItem = {
  href: string;
  label: string;
  group: NavGroup;
  /** Shown when the admin holds any of these; empty = everyone. */
  anyOf: readonly Permission[];
  icon?: NavIconName;
  /** Match only the exact pathname (prevents `/costs` from highlighting on `/costs/explorer`). */
  exact?: boolean;
  /** Paths under `href` that belong to another item (Step 4.2: `/people/reserved-usernames` isn't "People"). */
  exclude?: readonly string[];
};

/** Operations → Feature switches (Step 6.1, `app/(console)/operations/features`). */
export const FEATURE_SWITCHES_NAV_ITEM: NavItem = {
  href: "/operations/features",
  label: "Feature switches",
  group: "Operations",
  anyOf: ["features.read"],
  icon: "toggle-left",
};

/** Operations → Read-aloud cache (Step 6.5, `app/(console)/operations/speech-cache`). */
export const SPEECH_CACHE_NAV_ITEM: NavItem = {
  href: "/operations/speech-cache",
  label: "Read-aloud cache",
  group: "Operations",
  anyOf: ["speech.manage"],
  icon: "volume-2",
};

/** Operations → Metrics (Step 6.2, `app/(console)/operations/metrics`). */
export const METRICS_NAV_ITEM: NavItem = {
  href: "/operations/metrics",
  label: "Metrics",
  group: "Operations",
  anyOf: ["metrics.read"],
  icon: "activity",
};

/** Admin → Connection (Step 2.2, `app/(console)/admin/connection`). */
export const CONNECTION_NAV_ITEM: NavItem = {
  href: "/admin/connection",
  label: "Connection",
  group: "Admin",
  anyOf: ["settings.manage"],
  icon: "plug",
};

export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/",
    label: "Overview",
    group: "Overview",
    anyOf: [],
    icon: "layout-dashboard",
  },
  {
    href: "/people",
    label: "People",
    group: "People",
    anyOf: ["users.read"],
    icon: "users",
    exclude: [
      "/people/reserved-usernames",
      "/people/deletions",
      "/people/member-limit-graces",
      "/people/blocked-domains",
    ],
  },
  // Step 4.2.
  {
    href: "/people/reserved-usernames",
    label: "Reserved usernames",
    group: "People",
    anyOf: ["users.read"],
    icon: "at-sign",
  },
  // Step 4.4.
  {
    href: "/people/deletions",
    label: "Deletions",
    group: "People",
    anyOf: ["users.deletion"],
    icon: "user-x",
  },
  // Step 4.6.
  {
    href: "/people/member-limit-graces",
    label: "Over collaborator limit",
    group: "People",
    anyOf: ["users.read"],
    icon: "clock",
  },
  // Step 4.7.
  {
    href: "/people/blocked-domains",
    label: "Blocked domains",
    group: "People",
    anyOf: ["signups.manage"],
    icon: "ban",
  },
  // Step 4.5.
  {
    href: "/support",
    label: "Inbox",
    group: "Support",
    anyOf: ["support.read"],
    icon: "life-buoy",
  },
  // Step 5.3.
  {
    href: "/billing/events",
    label: "Events inbox",
    group: "Billing",
    anyOf: ["billing.read"],
    icon: "inbox",
  },
  // Step 5.1.
  {
    href: "/billing/disputes",
    label: "Disputes",
    group: "Billing",
    anyOf: ["billing.read"],
    icon: "credit-card",
  },
  // Step 5.5.
  {
    href: "/billing/drift",
    label: "Drift",
    group: "Billing",
    anyOf: ["billing.read"],
    icon: "refresh-cw",
  },
  // Step 5.2.
  {
    href: "/billing/adjustments",
    label: "Adjustments",
    group: "Billing",
    anyOf: ["credits.read"],
    icon: "coins",
  },
  // Costs: Steps 3.3 (Summary, Explorer, Plans, Top accounts) and 3.4.
  {
    href: "/costs",
    label: "Summary",
    group: "Costs",
    anyOf: ["costs.read"],
    icon: "dollar-sign",
    exact: true,
  },
  {
    href: "/costs/explorer",
    label: "Explorer",
    group: "Costs",
    anyOf: ["costs.read"],
    icon: "bar-chart-3",
  },
  {
    href: "/costs/plans",
    label: "Plans",
    group: "Costs",
    anyOf: ["costs.read"],
    icon: "layers",
  },
  {
    href: "/costs/top-accounts",
    label: "Top accounts",
    group: "Costs",
    anyOf: ["costs.accounts"],
    icon: "trophy",
  },
  {
    href: "/costs/pnl",
    label: "Monthly P&L",
    group: "Costs",
    anyOf: ["costs.read"],
    icon: "dollar-sign",
  },
  {
    href: "/costs/vendors",
    label: "Vendors & invoices",
    group: "Costs",
    anyOf: ["costs.manage"],
    icon: "receipt",
  },
  // Step 3.5.
  {
    href: "/costs/budgets",
    label: "Budgets",
    group: "Costs",
    anyOf: ["costs.manage"],
    icon: "target",
  },
  {
    href: "/costs/settings",
    label: "Cost settings",
    group: "Costs",
    anyOf: ["costs.manage"],
    icon: "sliders",
  },
  FEATURE_SWITCHES_NAV_ITEM,
  METRICS_NAV_ITEM,
  // Step 6.3.
  {
    href: "/operations/alerts",
    label: "Alerts",
    group: "Operations",
    anyOf: ["alerts.read"],
    icon: "bell",
  },
  // Step 6.4: Klecx's background jobs.
  {
    href: "/operations/jobs",
    label: "Jobs",
    group: "Operations",
    anyOf: ["jobs.read"],
    icon: "timer",
  },
  // Step 6.5: the read-aloud audio cache.
  SPEECH_CACHE_NAV_ITEM,
  {
    href: "/approvals",
    label: "Approvals",
    group: "Admin",
    anyOf: [],
    icon: "check-circle",
  },
  {
    href: "/admins",
    label: "Admins",
    group: "Admin",
    anyOf: ["admins.read"],
    icon: "shield",
  },
  {
    href: "/roles",
    label: "Roles",
    group: "Admin",
    anyOf: ["admins.read"],
    icon: "key-round",
  },
  {
    href: "/audit",
    label: "Audit log",
    group: "Admin",
    anyOf: ["admins.read"],
    icon: "scroll-text",
  },
  CONNECTION_NAV_ITEM,
];

export type NavGroupSection = {
  group: NavGroup;
  items: NavItem[];
};

/** The items an admin with `permissions` can open, in group order. */
export function navFor(
  permissions: Iterable<string>,
  items: readonly NavItem[] = NAV_ITEMS
): NavGroupSection[] {
  const held = new Set(permissions);
  const visible = items.filter(
    (i) => i.anyOf.length === 0 || i.anyOf.some((p) => held.has(p))
  );
  return NAV_GROUPS.map((group) => ({
    group,
    items: visible.filter((i) => i.group === group),
  })).filter((g) => g.items.length > 0);
}
