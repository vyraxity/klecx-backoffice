/**
 * Every permission of the backoffice, and the built-in roles (guide A3).
 *
 * This file is the **contract with Klecx**: Klecx's admin routes name the same
 * strings (`route({ admin: "<permission>" })`), and Step 2.2's contract test
 * fails if Klecx asks for one that isn't listed here. Change a key only
 * together with Klecx.
 *
 * Isomorphic (no server imports): the forms and `<Can>` use it too.
 */

export const PERMISSION_AREAS = [
  "Admin",
  "People",
  "Support",
  "Billing",
  "Costs",
  "Operations",
  "Settings",
] as const;
export type PermissionArea = (typeof PERMISSION_AREAS)[number];

export type PermissionDef = {
  key: string;
  label: string;
  /** What it allows (guide A3's table). */
  description: string;
  area: PermissionArea;
  /**
   * Whether its actions ask for a fresh two-factor code (guide A3, "Step-up").
   * Some permissions need step-up for only part of their actions (pausing
   * `ai` or `signups` with `features.manage`): those steps check it themselves.
   */
  stepUp: boolean;
};

export const PERMISSIONS = [
  {
    key: "admins.read",
    label: "See admins",
    description: "See admins, roles and the backoffice audit log",
    area: "Admin",
    stepUp: false,
  },
  {
    key: "admins.manage",
    label: "Manage admins",
    description:
      "Invite/disable admins, assign roles, create/edit custom roles. Never applies to the Owner",
    area: "Admin",
    stepUp: true,
  },
  {
    key: "ownership.transfer",
    label: "Transfer ownership",
    description:
      "Transfer the Owner role (Owner only, built in; can't be granted to another role)",
    area: "Admin",
    stepUp: true,
  },
  {
    key: "approvals.decide",
    label: "Decide approvals",
    description:
      "Approve or refuse four-eyes requests (credit adjustments over the threshold, IP reveals). Never one's own request",
    area: "Admin",
    stepUp: true,
  },
  {
    key: "users.read",
    label: "See accounts",
    description:
      "Search accounts and open the account page without personal details (ids, plan, status, dates, counts)",
    area: "People",
    stepUp: false,
  },
  {
    key: "users.pii",
    label: "See personal details",
    description:
      "See name, email, username, sign-in providers. Without it, emails show as j•••@g•••.com",
    area: "People",
    stepUp: false,
  },
  {
    key: "users.ip.request",
    label: "Request IP addresses",
    description:
      "Ask to see a person's sign-in IP addresses (needs an approval)",
    area: "People",
    stepUp: false,
  },
  {
    key: "users.moderate",
    label: "Moderate accounts",
    description: "Suspend/unsuspend accounts, freeze/unfreeze credits",
    area: "People",
    stepUp: false,
  },
  {
    key: "users.security",
    label: "Account security",
    description:
      "Reset two-factor, end sessions, remove a sign-in method, change the email, send a set-password link",
    area: "People",
    stepUp: true,
  },
  {
    key: "users.profile",
    label: "Edit usernames",
    description: "Reset the username-change limit, rename a username",
    area: "People",
    stepUp: false,
  },
  {
    key: "users.deletion",
    label: "Deleted accounts",
    description:
      "See deleted accounts; restore an account on the person's behalf",
    area: "People",
    stepUp: false,
  },
  {
    key: "users.erase",
    label: "Erase accounts",
    description: "Erase a deleted account now",
    area: "People",
    stepUp: true,
  },
  {
    key: "exports.manage",
    label: "Data exports",
    description:
      "See a person's data exports, re-run a failed one, allow an extra one",
    area: "People",
    stepUp: false,
  },
  {
    key: "support.read",
    label: "Read support tickets",
    description: "Read support tickets and their screenshots",
    area: "Support",
    stepUp: false,
  },
  {
    key: "support.manage",
    label: "Manage support tickets",
    description: "Change ticket status, add internal notes",
    area: "Support",
    stepUp: false,
  },
  {
    key: "collaborators.manage",
    label: "Collaborator limits",
    description:
      "See and extend collaborator-limit grace periods, restore suspended members",
    area: "Support",
    stepUp: false,
  },
  {
    key: "signups.manage",
    label: "Blocked sign-up domains",
    description: "Edit the blocked sign-up email domains",
    area: "People",
    stepUp: false,
  },
  {
    key: "billing.read",
    label: "See billing",
    description:
      "See subscriptions, checkouts, billing events, refund eligibility, drift",
    area: "Billing",
    stepUp: false,
  },
  {
    key: "billing.manage",
    label: "Manage billing",
    description:
      "Cancel or change a subscription, clear a dispute, re-sync from Creem, re-run a billing event",
    area: "Billing",
    stepUp: false,
  },
  {
    key: "credits.read",
    label: "See credits",
    description: "See balances, grants and the credit history",
    area: "Billing",
    stepUp: false,
  },
  {
    key: "credits.adjust",
    label: "Adjust credits",
    description:
      "Add or remove credits (within the role's limit; above it, a four-eyes approval)",
    area: "Billing",
    stepUp: false,
  },
  {
    key: "costs.read",
    label: "See costs",
    description: "See cost and revenue aggregates (per day, kind, model, plan)",
    area: "Costs",
    stepUp: false,
  },
  {
    key: "costs.accounts",
    label: "Costs per account",
    description:
      "See cost per account (top accounts, a person's costs). Emails still need users.pii",
    area: "Costs",
    stepUp: false,
  },
  {
    key: "costs.manage",
    label: "Manage costs",
    description:
      "Enter vendor invoices and fixed costs, edit fee rates, budgets and cost alert thresholds",
    area: "Costs",
    stepUp: false,
  },
  {
    key: "metrics.read",
    label: "See metrics",
    description: "Product and reliability metrics",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "alerts.read",
    label: "See alerts",
    description: "See alerts",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "alerts.manage",
    label: "Manage alerts",
    description: "Acknowledge alerts and edit thresholds",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "features.read",
    label: "See feature switches",
    description: "See feature switches",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "features.manage",
    label: "Pause and resume features",
    description:
      "Pause and resume feature switches (pausing ai or signups needs step-up)",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "jobs.read",
    label: "See background jobs",
    description: "See background job runs",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "jobs.run",
    label: "Run background jobs",
    description: "Run a job now",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "speech.manage",
    label: "Read-aloud cache",
    description: "Search and delete read-aloud cache entries",
    area: "Operations",
    stepUp: false,
  },
  {
    key: "settings.manage",
    label: "Backoffice settings",
    description: "Backoffice settings (environment links, retention)",
    area: "Settings",
    stepUp: false,
  },
] as const satisfies readonly PermissionDef[];

export type Permission = (typeof PERMISSIONS)[number]["key"];

export const PERMISSION_KEYS: readonly Permission[] = PERMISSIONS.map(
  (p) => p.key
);

const BY_KEY = new Map<string, PermissionDef>(
  PERMISSIONS.map((p) => [p.key, p])
);

export function isPermission(key: string): key is Permission {
  return BY_KEY.has(key);
}

export function permissionDef(key: Permission): PermissionDef {
  return BY_KEY.get(key)!;
}

/** Built into the Owner role; never given to any other role (guide A3). */
export const OWNER_ONLY_PERMISSIONS: readonly Permission[] = [
  "ownership.transfer",
];

/** Every permission a custom role may hold. */
export const GRANTABLE_PERMISSIONS: readonly Permission[] =
  PERMISSION_KEYS.filter((k) => !OWNER_ONLY_PERMISSIONS.includes(k));

/** `support.*` → every `support.` permission. */
function expand(patterns: readonly string[]): Permission[] {
  const out = new Set<Permission>();
  for (const p of patterns) {
    if (p.endsWith(".*")) {
      const prefix = p.slice(0, -1);
      const matches = PERMISSION_KEYS.filter((k) => k.startsWith(prefix));
      if (matches.length === 0) throw new Error(`No permission matches ${p}`);
      matches.forEach((m) => out.add(m));
    } else if (isPermission(p)) {
      out.add(p);
    } else {
      throw new Error(`Unknown permission ${p}`);
    }
  }
  return [...out];
}

/** Above this, every credit adjustment needs a second person's approval, whoever asks (guide A3). */
export const CREDIT_ADJUST_HARD_LIMIT = 5000;

export type BuiltInRoleKey =
  | "owner"
  | "admin"
  | "support"
  | "billing"
  | "trust_safety"
  | "operations"
  | "finance";

export type BuiltInRole = {
  key: BuiltInRoleKey;
  name: string;
  description: string;
  permissions: readonly Permission[];
  /** Credits per adjustment without approval; null = may not adjust credits. */
  creditAdjustLimit: number | null;
  /** Credits per day without approval; null = no daily limit beyond the per-adjustment one. */
  creditAdjustDailyLimit: number | null;
};

/**
 * Guide A3's "Built-in roles" table. Their permissions are read from here (not
 * from the database) and can't be edited; `syncBuiltInRoles()` keeps the
 * `roles` rows in step for display. Built-in role ids equal their keys.
 */
export const BUILT_IN_ROLES: readonly BuiltInRole[] = [
  {
    key: "owner",
    name: "Owner",
    description:
      "Exactly one. Everything, including transferring ownership. Moves only by ownership transfer.",
    permissions: PERMISSION_KEYS,
    creditAdjustLimit: 5000,
    creditAdjustDailyLimit: null,
  },
  {
    key: "admin",
    name: "Admin",
    description:
      "Stands in for the Owner: everything except transferring ownership, and never on the Owner's account.",
    permissions: GRANTABLE_PERMISSIONS,
    creditAdjustLimit: 5000,
    creditAdjustDailyLimit: null,
  },
  {
    key: "support",
    name: "Support",
    description: "Helps people with their accounts, data and support tickets.",
    permissions: expand([
      "users.read",
      "users.pii",
      "users.profile",
      "users.security",
      "users.deletion",
      "exports.manage",
      "support.*",
      "collaborators.manage",
      "billing.read",
      "credits.read",
      "credits.adjust",
      "features.read",
    ]),
    creditAdjustLimit: 500,
    creditAdjustDailyLimit: 2000,
  },
  {
    key: "billing",
    name: "Billing",
    description: "Subscriptions, payments and credits.",
    permissions: expand([
      "users.read",
      "users.pii",
      "billing.*",
      "credits.*",
      "costs.read",
      "costs.accounts",
      "support.read",
    ]),
    creditAdjustLimit: 5000,
    creditAdjustDailyLimit: null,
  },
  {
    key: "trust_safety",
    name: "Trust & Safety",
    description: "Abuse reports, suspensions and blocked sign-up domains.",
    permissions: expand([
      "users.read",
      "users.pii",
      "users.moderate",
      "signups.manage",
      "support.read",
      "costs.accounts",
      "features.read",
    ]),
    creditAdjustLimit: null,
    creditAdjustDailyLimit: null,
  },
  {
    key: "operations",
    name: "Operations",
    description: "Metrics, alerts, feature switches and background jobs.",
    permissions: expand([
      "users.read",
      "metrics.read",
      "alerts.*",
      "features.*",
      "jobs.*",
      "speech.manage",
      "costs.read",
    ]),
    creditAdjustLimit: null,
    creditAdjustDailyLimit: null,
  },
  {
    key: "finance",
    name: "Finance (read-only)",
    description: "Costs, revenue and billing, read-only except cost entries.",
    permissions: expand([
      "costs.read",
      "costs.accounts",
      "costs.manage",
      "metrics.read",
      "billing.read",
    ]),
    creditAdjustLimit: null,
    creditAdjustDailyLimit: null,
  },
];

export const OWNER_ROLE_KEY = "owner" satisfies BuiltInRoleKey;
export const ADMIN_ROLE_KEY = "admin" satisfies BuiltInRoleKey;

const BUILT_IN_BY_KEY = new Map<string, BuiltInRole>(
  BUILT_IN_ROLES.map((r) => [r.key, r])
);

export function builtInRole(key: string): BuiltInRole | undefined {
  return BUILT_IN_BY_KEY.get(key);
}

/** Whether `held` includes every permission of `wanted` ("nobody grants a permission they don't have"). */
export function includesAll(
  held: Iterable<string>,
  wanted: Iterable<string>
): boolean {
  const set = held instanceof Set ? held : new Set(held);
  for (const w of wanted) if (!set.has(w)) return false;
  return true;
}

/** The permissions of a role row: built-in roles from this file, custom roles from the row (unknown keys dropped). */
export function rolePermissions(role: {
  key: string;
  builtIn: boolean;
  permissions: readonly string[];
}): Permission[] {
  if (role.builtIn) return [...(builtInRole(role.key)?.permissions ?? [])];
  return role.permissions.filter(
    (p): p is Permission =>
      isPermission(p) && !OWNER_ONLY_PERMISSIONS.includes(p as Permission)
  );
}
