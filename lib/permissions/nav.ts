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
  | "activity"
  | "check-circle"
  | "shield"
  | "key-round"
  | "scroll-text"
  | "plug";

export type NavItem = {
  href: string;
  label: string;
  group: NavGroup;
  /** Shown when the admin holds any of these; empty = everyone. */
  anyOf: readonly Permission[];
  icon?: NavIconName;
};

/**
 * Ready-to-add nav entry for Step 2.2 (Klecx client and connection page).
 * Not included in `NAV_ITEMS` yet because the page doesn't exist until Step 2.2
 * merges (rule: a link exists only when its page works). Step 2.2 adds this
 * entry to `NAV_ITEMS`.
 */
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
