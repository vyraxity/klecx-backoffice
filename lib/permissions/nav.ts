import type { Permission } from "@/lib/permissions/catalog";

/**
 * The console's navigation, filtered by permission. Step 1.4's shell renders
 * it (sidebar groups Overview · People · Support · Billing · Costs ·
 * Operations · Admin); each later step adds its screens here. Only screens
 * that exist are listed (a link must lead somewhere that works).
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

export type NavItem = {
  href: string;
  label: string;
  group: NavGroup;
  /** Shown when the admin holds any of these; empty = everyone. */
  anyOf: readonly Permission[];
};

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Overview", group: "Overview", anyOf: [] },
  { href: "/approvals", label: "Approvals", group: "Admin", anyOf: [] },
  { href: "/admins", label: "Admins", group: "Admin", anyOf: ["admins.read"] },
  { href: "/roles", label: "Roles", group: "Admin", anyOf: ["admins.read"] },
  {
    href: "/audit",
    label: "Audit log",
    group: "Admin",
    anyOf: ["admins.read"],
  },
  {
    href: "/admin/connection",
    label: "Connection",
    group: "Admin",
    anyOf: ["settings.manage"],
  },
];

/** The items an admin with `permissions` can open, in group order. */
export function navFor(
  permissions: Iterable<string>
): { group: NavGroup; items: NavItem[] }[] {
  const held = new Set(permissions);
  const visible = NAV_ITEMS.filter(
    (i) => i.anyOf.length === 0 || i.anyOf.some((p) => held.has(p))
  );
  return NAV_GROUPS.map((group) => ({
    group,
    items: visible.filter((i) => i.group === group),
  })).filter((g) => g.items.length > 0);
}
