import fs from "node:fs";
import path from "node:path";
import {
  BUILT_IN_ROLES,
  GRANTABLE_PERMISSIONS,
  PERMISSION_KEYS,
  PERMISSIONS,
  rolePermissions,
} from "@/lib/permissions/catalog";
import { navFor } from "@/lib/permissions/nav";

/**
 * The catalog is the contract with Klecx (guide A3). These lists are copied
 * from the guide's tables by hand, not computed from the catalog, so a change
 * to either shows up here.
 */
const A3_PERMISSIONS = [
  "admins.read",
  "admins.manage",
  "ownership.transfer",
  "approvals.decide",
  "users.read",
  "users.pii",
  "users.ip.request",
  "users.moderate",
  "users.security",
  "users.profile",
  "users.deletion",
  "users.erase",
  "exports.manage",
  "support.read",
  "support.manage",
  "collaborators.manage",
  "signups.manage",
  "billing.read",
  "billing.manage",
  "credits.read",
  "credits.adjust",
  "costs.read",
  "costs.accounts",
  "costs.manage",
  "metrics.read",
  "alerts.read",
  "alerts.manage",
  "features.read",
  "features.manage",
  "jobs.read",
  "jobs.run",
  "speech.manage",
  "settings.manage",
];

const A3_ROLES: Record<
  string,
  { permissions: string[]; limit: number | null; daily: number | null }
> = {
  owner: { permissions: A3_PERMISSIONS, limit: 5000, daily: null },
  admin: {
    permissions: A3_PERMISSIONS.filter((p) => p !== "ownership.transfer"),
    limit: 5000,
    daily: null,
  },
  support: {
    permissions: [
      "users.read",
      "users.pii",
      "users.profile",
      "users.security",
      "users.deletion",
      "exports.manage",
      "support.read",
      "support.manage",
      "collaborators.manage",
      "billing.read",
      "credits.read",
      "credits.adjust",
      "features.read",
    ],
    limit: 500,
    daily: 2000,
  },
  billing: {
    permissions: [
      "users.read",
      "users.pii",
      "billing.read",
      "billing.manage",
      "credits.read",
      "credits.adjust",
      "costs.read",
      "costs.accounts",
      "support.read",
    ],
    limit: 5000,
    daily: null,
  },
  trust_safety: {
    permissions: [
      "users.read",
      "users.pii",
      "users.moderate",
      "signups.manage",
      "support.read",
      "costs.accounts",
      "features.read",
    ],
    limit: null,
    daily: null,
  },
  operations: {
    permissions: [
      "users.read",
      "metrics.read",
      "alerts.read",
      "alerts.manage",
      "features.read",
      "features.manage",
      "jobs.read",
      "jobs.run",
      "speech.manage",
      "costs.read",
    ],
    limit: null,
    daily: null,
  },
  finance: {
    permissions: [
      "costs.read",
      "costs.accounts",
      "costs.manage",
      "metrics.read",
      "billing.read",
    ],
    limit: null,
    daily: null,
  },
};

const sorted = (a: readonly string[]) => [...a].sort();

describe("permission catalog (guide A3)", () => {
  it("lists exactly A3's permissions, each once, with a label, description and area", () => {
    expect(sorted(PERMISSION_KEYS)).toEqual(sorted(A3_PERMISSIONS));
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
    for (const p of PERMISSIONS) {
      expect(p.key).toMatch(/^[a-z]+(\.[a-z]+)+$/);
      expect(p.label.length).toBeGreaterThan(2);
      expect(p.description.length).toBeGreaterThan(5);
    }
  });

  it("asks for step-up where A3 says", () => {
    const stepUp = PERMISSIONS.filter((p) => p.stepUp).map((p) => p.key);
    expect(sorted(stepUp)).toEqual(
      sorted([
        "admins.manage",
        "ownership.transfer",
        "approvals.decide",
        "users.security",
        "users.erase",
      ])
    );
  });

  it("ownership.transfer is the Owner's alone", () => {
    expect(GRANTABLE_PERMISSIONS).not.toContain("ownership.transfer");
    // A custom role row that somehow holds it doesn't grant it.
    expect(
      rolePermissions({
        key: "custom_x",
        builtIn: false,
        permissions: ["ownership.transfer", "users.read", "nope"],
      })
    ).toEqual(["users.read"]);
  });

  it.each(Object.entries(A3_ROLES))(
    "built-in role %s matches A3",
    (key, expected) => {
      const role = BUILT_IN_ROLES.find((r) => r.key === key)!;
      expect(role).toBeDefined();
      expect(sorted(role.permissions)).toEqual(sorted(expected.permissions));
      expect(role.creditAdjustLimit).toBe(expected.limit);
      expect(role.creditAdjustDailyLimit).toBe(expected.daily);
    }
  );

  it("has no other built-in role", () => {
    expect(sorted(BUILT_IN_ROLES.map((r) => r.key))).toEqual(
      sorted(Object.keys(A3_ROLES))
    );
  });

  it("the migration seeded the same built-in roles", () => {
    const dir = path.join(process.cwd(), "prisma", "migrations");
    const sql = fs
      .readdirSync(dir)
      .filter((d) => fs.existsSync(path.join(dir, d, "migration.sql")))
      .map((d) => fs.readFileSync(path.join(dir, d, "migration.sql"), "utf8"))
      .join("\n");
    for (const role of BUILT_IN_ROLES) {
      const line = sql
        .split("\n")
        .find((l) => l.trim().startsWith(`('${role.key}', '${role.key}'`));
      expect(line).toBeDefined();
      const perms = /ARRAY\[(.*?)\]::TEXT\[\]/
        .exec(line!)![1]!
        .split(",")
        .map((s) => s.trim().replace(/'/g, ""));
      expect(sorted(perms)).toEqual(sorted(role.permissions));
    }
  });
});

describe("navigation", () => {
  const labels = (perms: readonly string[]) =>
    navFor(perms).flatMap((g) => g.items.map((i) => i.label));

  it("shows the admin screens only with admins.read", () => {
    expect(labels(A3_ROLES.owner!.permissions)).toEqual([
      "Overview",
      "People",
      "Reserved usernames",
      "Deletions",
      "Over collaborator limit",
      "Blocked domains",
      "Inbox",
      "Events inbox",
      "Disputes",
      "Drift",
      "Adjustments",
      "Summary",
      "Explorer",
      "Plans",
      "Top accounts",
      "Monthly P&L",
      "Vendors & invoices",
      "Budgets",
      "Cost settings",
      "Feature switches",
      "Metrics",
      "Alerts",
      "Jobs",
      "Read-aloud cache",
      "Approvals",
      "Admins",
      "Roles",
      "Audit log",
      "Connection",
    ]);
    // Step 2.2: Admin → Connection needs settings.manage.
    expect(labels(A3_ROLES.operations!.permissions)).not.toContain(
      "Connection"
    );
    // Step 6.1: Operations → Feature switches needs features.read.
    expect(labels(A3_ROLES.operations!.permissions)).toContain(
      "Feature switches"
    );
    expect(labels(A3_ROLES.finance!.permissions)).not.toContain(
      "Feature switches"
    );
    expect(labels(A3_ROLES.support!.permissions)).toEqual([
      "Overview",
      "People",
      "Reserved usernames",
      "Deletions",
      "Over collaborator limit",
      "Inbox",
      "Events inbox",
      "Disputes",
      "Drift",
      "Adjustments",
      "Feature switches",
      "Approvals",
    ]);
    expect(labels([])).toEqual(["Overview", "Approvals"]);
  });
});
