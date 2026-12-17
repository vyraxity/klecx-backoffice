import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { setVendorBudget } from "@/server/services/cost-entries";
import { getBudgetsOverview, syncAiBudgetToKlecx } from "@/server/services/budgets";
import {
  ALERT_KINDS,
  getAlertKind,
  resolveAlertLinks,
} from "@/lib/alerts/kinds";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";

/**
 * Guide Step 3.5: alert registry (`lib/alerts/kinds.ts`), Costs → Budgets
 * (`costs.manage`), and syncing the AI provider monthly budget to Klecx.
 */

const NOW = new Date("2026-12-17T12:00:00Z");
const saved = { ...process.env };

beforeAll(() => {
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
});

afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  await db.$disconnect();
});

beforeEach(async () => {
  await resetDb();
  fakeKlecx.reset();
});

const auditRows = (action: string) =>
  db.adminAuditLog.findMany({
    where: { action },
    orderBy: { createdAt: "asc" },
  });

describe("Step 3.5 — alert registry (lib/alerts/kinds.ts)", () => {
  it("registers all four Step 3.5 cost alert keys with labels, severities, and links", () => {
    for (const key of [
      "cost_daily_spike",
      "account_cost_spike",
      "plan_margin_negative",
      "budget_exceeded",
    ]) {
      const def = ALERT_KINDS[key];
      expect(def).toBeDefined();
      expect(def!.label.length).toBeGreaterThan(3);
      expect(def!.category).toBe("cost");
    }

    expect(ALERT_KINDS.budget_exceeded!.severity).toBe("critical");
    expect(ALERT_KINDS.cost_daily_spike!.severity).toBe("warning");

    // Lookup works by both snake_case key (with :id suffix) and camelCase kind.
    expect(getAlertKind("account_cost_spike:usr_42")?.kind).toBe(
      "accountCostSpike"
    );
    expect(getAlertKind("accountCostSpike")?.keyPrefix).toBe(
      "account_cost_spike"
    );
    expect(getAlertKind("plan_margin_negative:STANDARD")?.kind).toBe(
      "planMarginNegative"
    );
    expect(getAlertKind("unknown_alert_key")).toBeNull();
  });

  it("resolves account and cost links and filters them by permissions", () => {
    const accountLinks = resolveAlertLinks("account_cost_spike:usr_42", {
      userId: "usr_42",
    });
    expect(accountLinks.map((l) => l.href)).toEqual([
      "/people/usr_42/costs",
      "/people/usr_42",
      "/costs/top-accounts",
    ]);

    // Filter to a permission set with only costs.accounts (no users.read).
    const filtered = resolveAlertLinks(
      "account_cost_spike",
      { userId: "usr_42" },
      new Set(["costs.accounts"])
    );
    expect(filtered.map((l) => l.href)).toEqual([
      "/people/usr_42/costs",
      "/costs/top-accounts",
    ]);

    expect(
      resolveAlertLinks("budget_exceeded").map((l) => l.href)
    ).toContain("/costs/budgets");
    expect(
      resolveAlertLinks("plan_margin_negative").map((l) => l.href)
    ).toContain("/costs/plans");
    expect(
      resolveAlertLinks("cost_daily_spike").map((l) => l.href)
    ).toContain("/operations/features");
  });
});

describe("Step 3.5 — Costs → Budgets and Klecx AI budget sync", () => {
  it("enforces costs.manage on budgets overview, saving, and syncing", async () => {
    const { actor: support } = await staff(["support"]);

    await expect(getBudgetsOverview(support, { now: NOW })).rejects.toMatchObject(
      { code: "forbidden" }
    );
    await expect(
      setVendorBudget(support, {
        vendor: "ai_provider",
        effectiveFrom: "2026-12",
        amountUsd: "250",
        reason: "Try to set budget",
        now: NOW,
      })
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      syncAiBudgetToKlecx(support, { now: NOW })
    ).rejects.toMatchObject({ code: "forbidden" });

    // Navigation & route permission map check.
    expect(ROUTE_PERMISSIONS["/costs/budgets"]).toBe("costs.manage");
    const financeNav = navFor(["costs.manage"]).flatMap((g) =>
      g.items.map((i) => i.href)
    );
    const readOnlyNav = navFor(["costs.read"]).flatMap((g) =>
      g.items.map((i) => i.href)
    );
    expect(financeNav).toContain("/costs/budgets");
    expect(readOnlyNav).not.toContain("/costs/budgets");
  });

  it("saves vendor budgets and automatically syncs ai_provider budget to Klecx", async () => {
    const { actor } = await staff(["finance"]);

    // Non-AI vendor does not call Klecx.
    const vercelRes = await setVendorBudget(actor, {
      vendor: "vercel",
      effectiveFrom: "2026-12",
      amountUsd: "40",
      reason: "Monthly Vercel budget",
      now: NOW,
    });
    expect(vercelRes.klecxSync).toBe("not_applicable");
    expect(fakeKlecx.aiBudget().monthlyAiBudgetMicroUsd).toBeNull();

    // AI provider budget saves locally and syncs to Klecx.
    const aiRes = await setVendorBudget(actor, {
      vendor: "ai_provider",
      effectiveFrom: "2026-12",
      amountUsd: "300",
      reason: "December AI budget",
      now: NOW,
    });
    expect(aiRes.klecxSync).toBe("synced");
    expect(fakeKlecx.aiBudget().monthlyAiBudgetMicroUsd).toBe(300_000_000);

    const overview = await getBudgetsOverview(actor, { now: NOW });
    expect(overview.month).toBe("2026-12");
    expect(overview.aiBudgetSync.inSync).toBe(true);
    expect(overview.aiBudgetSync.backofficeMicroUsd).toBe(300_000_000n);
    expect(overview.aiBudgetSync.klecxMicroUsd).toBe(300_000_000n);

    // Clearing the AI budget syncs null to Klecx.
    const clearRes = await setVendorBudget(actor, {
      vendor: "ai_provider",
      effectiveFrom: "2026-12",
      amountUsd: "",
      reason: "Remove December cap",
      now: NOW,
    });
    expect(clearRes.klecxSync).toBe("synced");
    expect(fakeKlecx.aiBudget().monthlyAiBudgetMicroUsd).toBeNull();

    expect(await auditRows("cost_budget.synced_to_klecx")).toHaveLength(2);
  });

  it("keeps the local save when Klecx is unavailable and lets staff retry sync", async () => {
    const { actor } = await staff(["finance"]);

    fakeKlecx.failNext(503, "unavailable", "Klecx temporarily unavailable");
    const res = await setVendorBudget(actor, {
      vendor: "ai_provider",
      effectiveFrom: "2026-12",
      amountUsd: "450",
      reason: "Set AI budget during outage",
      now: NOW,
    });
    expect(res.klecxSync).toBe("failed");
    expect(res.klecxError?.code).toBe("unavailable");

    // Overview shows out of sync (backoffice has $450, Klecx still has null).
    const before = await getBudgetsOverview(actor, { now: NOW });
    expect(before.aiBudgetSync.inSync).toBe(false);
    expect(before.aiBudgetSync.backofficeMicroUsd).toBe(450_000_000n);
    expect(before.aiBudgetSync.klecxMicroUsd).toBeNull();

    // Retry sync brings Klecx into sync.
    const synced = await syncAiBudgetToKlecx(actor, {
      reason: "Retry after outage",
      now: NOW,
    });
    expect(synced.monthlyAiBudgetMicroUsd).toBe(450_000_000);
    expect(fakeKlecx.aiBudget().monthlyAiBudgetMicroUsd).toBe(450_000_000);

    const after = await getBudgetsOverview(actor, { now: NOW });
    expect(after.aiBudgetSync.inSync).toBe(true);
  });
});
