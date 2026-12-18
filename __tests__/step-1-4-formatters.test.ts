import { BUILT_IN_ROLES } from "@/lib/permissions/catalog";
import { CONNECTION_NAV_ITEM, NAV_ITEMS, navFor } from "@/lib/permissions/nav";
import { personPath } from "@/lib/routes/people";
import {
  formatMicroUsd,
  hasSubCentPrecision,
  parseMicroUsd,
} from "@/lib/format/money";
import { formatCredits, parseCredits } from "@/lib/format/credits";
import { formatLocalDateTime, formatUtc, parseDate } from "@/lib/format/date";
import { parseTheme } from "@/lib/theme";

describe("formatMicroUsd", () => {
  it("formats zero, positive, negative and large bigint amounts accurately", () => {
    expect(formatMicroUsd(0)).toBe("$0.00");
    expect(formatMicroUsd(0, { signed: true })).toBe("$0.00");
    expect(formatMicroUsd(1_500_000)).toBe("$1.50");
    expect(formatMicroUsd(1_500_000, { signed: true })).toBe("+$1.50");
    expect(formatMicroUsd(-2_345_000)).toBe("-$2.35");
    expect(formatMicroUsd("123456789000000")).toBe("$123,456,789.00");
    expect(formatMicroUsd(9_007_199_254_740_993n)).toBe("$9,007,199,254.74");
  });

  it("supports cents, auto, and exact precisions without -$0.00", () => {
    expect(formatMicroUsd(4_500, { precision: "cents" })).toBe("$0.00");
    expect(formatMicroUsd(-1_000, { precision: "cents" })).toBe("$0.00");
    expect(formatMicroUsd(4_500, { precision: "auto" })).toBe("$0.0045");
    expect(formatMicroUsd(123, { precision: "auto" })).toBe("$0.000123");
    expect(formatMicroUsd(1_505_000, { precision: "auto" })).toBe("$1.51");
    expect(formatMicroUsd(1_505_000, { precision: "exact" })).toBe("$1.505");
    expect(formatMicroUsd(1_500_000, { precision: "exact" })).toBe("$1.50");
    expect(hasSubCentPrecision(4_500)).toBe(true);
    expect(hasSubCentPrecision(10_000)).toBe(false);
  });

  it("handles null, undefined and invalid inputs safely", () => {
    expect(parseMicroUsd(null)).toBeNull();
    expect(parseMicroUsd(undefined)).toBeNull();
    expect(parseMicroUsd("12.34")).toBeNull();
    expect(parseMicroUsd(Number.NaN)).toBeNull();
    expect(formatMicroUsd(null)).toBe("—");
    expect(formatMicroUsd("not-a-number")).toBe("—");
  });
});

describe("formatCredits", () => {
  it("formats singular, plural, signed and unitless credit values", () => {
    expect(formatCredits(0)).toBe("0 credits");
    expect(formatCredits(1)).toBe("1 credit");
    expect(formatCredits(-1)).toBe("-1 credit");
    expect(formatCredits(5000)).toBe("5,000 credits");
    expect(formatCredits(500, { signed: true })).toBe("+500 credits");
    expect(formatCredits(-250, { signed: true })).toBe("-250 credits");
    expect(formatCredits(0, { signed: true })).toBe("0 credits");
    expect(formatCredits(1200, { showUnit: false })).toBe("1,200");
    expect(parseCredits("42")).toBe(42n);
    expect(formatCredits(null)).toBe("—");
  });
});

describe("date formatting", () => {
  const iso = "2026-12-10T13:04:00.000Z";

  it("formats UTC and local Intl strings", () => {
    expect(formatUtc(iso)).toBe("2026-12-10 13:04 UTC");
    expect(formatUtc(null)).toBe("—");
    expect(parseDate("invalid")).toBeNull();
    expect(formatLocalDateTime(iso, "date", "UTC")).toContain("2026");
    expect(formatLocalDateTime(iso, "time", "Africa/Lagos")).toContain("2:04");
    expect(formatLocalDateTime(iso, "datetime", "UTC")).toContain(
      "Dec 10, 2026"
    );
  });
});

describe("personPath", () => {
  it("agrees on /people/[userId] for Overview and /people/[userId]/<tab> for sub-routes", () => {
    expect(personPath("usr_123")).toBe("/people/usr_123");
    expect(personPath("usr_123", "overview")).toBe("/people/usr_123");
    expect(personPath("usr_123", "billing")).toBe("/people/usr_123/billing");
    expect(personPath("usr_123", "costs")).toBe("/people/usr_123/costs");
    expect(personPath("id/with space", "credits")).toBe(
      "/people/id%2Fwith%20space/credits"
    );
  });
});

describe("parseTheme", () => {
  it("accepts only known theme values and defaults to system", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("system");
    expect(parseTheme("invalid")).toBe("system");
    expect(parseTheme(undefined)).toBe("system");
  });
});

describe("permission-filtered navigation", () => {
  it("hides sections without screens yet and filters Admin and Costs links by permission", () => {
    for (const role of BUILT_IN_ROLES) {
      const sections = navFor(role.permissions);
      const groups = sections.map((s) => s.group);
      const hrefs = sections.flatMap((s) => s.items.map((i) => i.href));

      // People (Step 4.1) needs users.read; groups without screens yet are hidden.
      const people = role.permissions.includes("users.read");
      expect(groups.includes("People")).toBe(people);
      // Support → Inbox (Step 4.5) needs support.read.
      expect(groups.includes("Support")).toBe(
        role.permissions.includes("support.read")
      );
      // Billing → Disputes (Step 5.1) needs billing.read, Adjustments (Step 5.2) credits.read.
      expect(groups.includes("Billing")).toBe(
        role.permissions.includes("billing.read") ||
          role.permissions.includes("credits.read")
      );
      // Operations → Feature switches (Step 6.1, features.read) and Read-aloud cache (Step 6.5, speech.manage).
      const features = role.permissions.includes("features.read");
      const speech = role.permissions.includes("speech.manage");
      // Operations also shows with Metrics (Step 6.2) or Alerts (Step 6.3).
      expect(groups.includes("Operations")).toBe(
        features ||
          speech ||
          role.permissions.includes("metrics.read") ||
          role.permissions.includes("alerts.read")
      );
      // Costs: Step 3.3 (Summary, Explorer, Plans with costs.read; Top accounts
      // with costs.accounts) and Step 3.4 (P&L with costs.read, the rest with costs.manage).
      const perms: readonly string[] = role.permissions;
      const costs = [
        ...(perms.includes("costs.read")
          ? ["/costs", "/costs/explorer", "/costs/plans"]
          : []),
        ...(perms.includes("costs.accounts") ? ["/costs/top-accounts"] : []),
        ...(perms.includes("costs.read") ? ["/costs/pnl"] : []),
        ...(perms.includes("costs.manage")
          ? ["/costs/vendors", "/costs/budgets", "/costs/settings"]
          : []),
      ];
      expect(hrefs.filter((h) => h.startsWith("/costs"))).toEqual(costs);
      expect(groups.includes("Costs")).toBe(costs.length > 0);
      if (role.key === "owner" || role.key === "admin") {
        expect(hrefs.filter((h) => !h.startsWith("/costs"))).toEqual([
          "/",
          "/people",
          "/people/reserved-usernames",
          "/people/deletions",
          "/people/member-limit-graces",
          "/people/blocked-domains",
          "/support",
          "/billing/events",
          "/billing/disputes",
          "/billing/drift",
          "/billing/adjustments",
          "/operations/features",
          "/operations/speech-cache",
          "/operations/metrics",
          "/operations/alerts",
          "/operations/jobs",
          "/approvals",
          "/admins",
          "/roles",
          "/audit",
          CONNECTION_NAV_ITEM.href,
        ]);
      } else {
        expect(hrefs.filter((h) => !h.startsWith("/costs"))).toEqual([
          "/",
          ...(people ? ["/people", "/people/reserved-usernames"] : []),
          // Step 4.4: People → Deletions needs users.deletion.
          ...(perms.includes("users.deletion") ? ["/people/deletions"] : []),
          // Step 4.6: People → Over collaborator limit needs users.read.
          ...(people ? ["/people/member-limit-graces"] : []),
          // Step 4.7: People → Blocked domains needs signups.manage.
          ...(perms.includes("signups.manage")
            ? ["/people/blocked-domains"]
            : []),
          ...(role.permissions.includes("support.read") ? ["/support"] : []),
          ...(perms.includes("billing.read") ? ["/billing/events", "/billing/disputes", "/billing/drift"] : []),
          ...(perms.includes("credits.read") ? ["/billing/adjustments"] : []),
          ...(features ? ["/operations/features"] : []),
          ...(speech ? ["/operations/speech-cache"] : []),
          ...(perms.includes("metrics.read") ? ["/operations/metrics"] : []),
          ...(perms.includes("alerts.read") ? ["/operations/alerts"] : []),
          // Step 6.4: Operations → Jobs needs jobs.read.
          ...(perms.includes("jobs.read") ? ["/operations/jobs"] : []),
          "/approvals",
        ]);
      }
    }
  });

  it("lists Admin → Connection (Step 2.2) only for settings.manage", () => {
    expect(CONNECTION_NAV_ITEM).toMatchObject({
      href: "/admin/connection",
      label: "Connection",
      group: "Admin",
      anyOf: ["settings.manage"],
    });

    expect(NAV_ITEMS).toContain(CONNECTION_NAV_ITEM);
    for (const role of BUILT_IN_ROLES) {
      const hrefs = navFor(role.permissions).flatMap((s) =>
        s.items.map((i) => i.href)
      );
      const expectsConnection = role.permissions.includes("settings.manage");
      expect(hrefs.includes("/admin/connection")).toBe(expectsConnection);
    }
  });
});
