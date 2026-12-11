import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { signedInStaff, staff } from "@/test-utils/actors";
import { CookieJar } from "@/test-utils/auth";
import { resetMemoryLimits } from "@/server/rate-limit";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { klecxFor } from "@/server/klecx/client";
import { klecxUserCostsSchema } from "@/lib/schemas/klecx/costs";
import {
  exportCostBreakdownCsv,
  loadCostExplorerData,
  loadCostPlansData,
  loadCostSummaryData,
  loadOverviewCostData,
  loadTopAccountsData,
} from "@/server/services/costs";
import { GET as exportCostsCsvRoute } from "@/app/api/costs/export/route";
import { BUILT_IN_ROLES } from "@/lib/permissions/catalog";
import { navFor } from "@/lib/permissions/nav";

/**
 * Guide Step 3.3 integration tests:
 * - Fake Klecx serves all 7 Step 3.2 cost & usage snapshot routes with token,
 *   permission, range, and PII enforcement.
 * - Backoffice cost loaders & `/api/costs/export` enforce permissions and
 *   audit refusals and CSV exports.
 * - Klecx errors degrade cleanly to `KlecxErrorView` with traceable requestId.
 */

const prevFake = process.env.KLECX_FAKE;

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
  fakeKlecx.reset();
});

afterAll(async () => {
  if (prevFake === undefined) delete process.env.KLECX_FAKE;
  else process.env.KLECX_FAKE = prevFake;
  resetEnvForTests();
  await db.$disconnect();
});

describe("fake Klecx Step 3.2 cost & usage routes", () => {
  const range = { from: "2026-12-01", to: "2026-12-10" };

  it("loads Overview, Summary, Explorer, Plans, and user costs for an admin with costs.read + costs.accounts", async () => {
    const { actor } = await staff(["finance"]);

    const overview = await loadOverviewCostData(actor, new Date("2026-12-11T12:00:00Z"));
    expect(overview.ok).toBe(true);
    if (overview.ok) {
      expect(overview.data.summary.range.from).toBe("2026-12-01");
      expect(overview.data.summary.searches.freeRequestsPerMonth).toBe(5_000);
      expect(overview.data.summary.searches.dailyRequestCap).toBe(1_500);
      expect(overview.data.snapshot.latest?.accounts.payingTotal).toBeGreaterThan(0);
    }

    const summary = await loadCostSummaryData(actor, range);
    expect(summary.ok).toBe(true);
    if (summary.ok) {
      expect(summary.data.summary.range.days).toBe(10);
      expect(summary.data.timeseries.days).toHaveLength(10);
      expect(summary.data.timeseries.groupBy).toBe("kind");
    }

    const explorer = await loadCostExplorerData(actor, range, "model");
    expect(explorer.ok).toBe(true);
    if (explorer.ok) {
      expect(explorer.data.breakdown.by).toBe("model");
      expect(explorer.data.breakdown.rows.length).toBeGreaterThan(0);
      expect(explorer.data.timeseries.groupBy).toBe("model");
    }

    const plans = await loadCostPlansData(actor, range, new Date("2026-12-11T12:00:00Z"));
    expect(plans.ok).toBe(true);
    if (plans.ok) {
      expect(plans.data.unitEconomics.rows.length).toBe(7);
      expect(plans.data.whatIfBaseline.unitEconomics.range.days).toBe(30);
      expect(plans.data.whatIfBaseline.modelBreakdown.by).toBe("model");
    }

    // Also verify GET /api/v1/admin/users/:id/costs in fake Klecx for Step 4.1.
    const klecx = await klecxFor(actor);
    const userCosts = await klecx.get(
      "/api/v1/admin/users/user_01/costs?from=2026-12-01&to=2026-12-05",
      klecxUserCostsSchema
    );
    expect(userCosts.userId).toBe("user_01");
    expect(userCosts.daily).toHaveLength(5);
  });

  it("hides top-account emails without users.pii and includes them with users.pii", async () => {
    // Finance has costs.accounts, NOT users.pii
    const { actor: finance } = await staff(["finance"]);
    const noPii = await loadTopAccountsData(finance, range, 10);
    expect(noPii.ok).toBe(true);
    if (noPii.ok) {
      expect(noPii.data.hasPii).toBe(false);
      expect(noPii.data.accounts.length).toBeGreaterThan(0);
      for (const acc of noPii.data.accounts) {
        expect(acc.email).toBeNull();
      }
    }

    // Billing has costs.accounts AND users.pii
    const { actor: billing } = await staff(["billing"]);
    const withPii = await loadTopAccountsData(billing, range, 10);
    expect(withPii.ok).toBe(true);
    if (withPii.ok) {
      expect(withPii.data.hasPii).toBe(true);
      expect(withPii.data.accounts[0]?.email).toBe("heavy.pro@example.com");
    }
  });

  it("returns KlecxErrorView with requestId when Klecx fails", async () => {
    const { actor } = await staff(["finance"]);
    // A GET is retried once after a 503, so both attempts must fail.
    fakeKlecx.failNext(503, "unavailable", "Service down");
    fakeKlecx.failNext(503, "unavailable", "Service down");
    const res = await loadTopAccountsData(actor, range, 50);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.status).toBe(503);
      expect(res.error.code).toBe("unavailable");
      expect(res.error.requestId).toBeTruthy();
    }
  });
});

describe("permission enforcement for cost services and CSV export", () => {
  const range = { from: "2026-12-01", to: "2026-12-10" };

  it("refuses costs.read loaders for Support (lacks costs.read) and audits the refusal", async () => {
    const { actor: support } = await staff(["support"]);
    await expect(loadCostSummaryData(support, range)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      loadCostExplorerData(support, range, "kind")
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(loadCostPlansData(support, range)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      exportCostBreakdownCsv(support, range, "kind")
    ).rejects.toMatchObject({ code: "forbidden" });

    // Refused BEFORE sending to Klecx.
    expect(fakeKlecx.requests).toHaveLength(0);
    const refusals = await db.adminAuditLog.count({
      where: { adminId: support.id, result: "refused", permission: "costs.read" },
    });
    expect(refusals).toBeGreaterThanOrEqual(4);
  });

  it("refuses top accounts for Operations (has costs.read, lacks costs.accounts)", async () => {
    const { actor: ops } = await staff(["operations"]);
    await expect(loadTopAccountsData(ops, range)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(fakeKlecx.requests).toHaveLength(0);
    const refusal = await db.adminAuditLog.findFirst({
      where: { adminId: ops.id, result: "refused" },
    });
    expect(refusal?.permission).toBe("costs.accounts");
  });

  it("GET /api/costs/export returns 401 signed out, 403 without costs.read, and audited CSV with it", async () => {
    const makeReq = (jar?: CookieJar, qs = "from=2026-12-01&to=2026-12-05&by=kind") =>
      new Request(`http://localhost:3200/api/costs/export?${qs}`, {
        headers: jar?.headers(),
      });

    expect((await exportCostsCsvRoute(makeReq())).status).toBe(401);

    const support = await signedInStaff("support@example.com", ["support"]);
    const forbidden = await exportCostsCsvRoute(makeReq(support.jar));
    expect(forbidden.status).toBe(403);
    expect(
      await db.adminAuditLog.count({
        where: { adminId: support.admin.id, result: "refused" },
      })
    ).toBe(1);

    const finance = await signedInStaff("finance@example.com", ["finance"]);
    const okRes = await exportCostsCsvRoute(makeReq(finance.jar));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toContain("text/csv");
    expect(okRes.headers.get("content-disposition")).toContain(
      "klecx-costs-kind-2026-12-01-to-2026-12-05.csv"
    );
    const body = await okRes.text();
    expect(body).toMatch(/^"group_by","key","label","from_utc","to_utc"/);
    expect(body).toContain('"TEXT"');

    expect(
      await db.adminAuditLog.count({
        where: { adminId: finance.admin.id, action: "costs.exported" },
      })
    ).toBe(1);
  });

  it("navFor() exposes each Costs screen only to roles holding its permission", () => {
    const byKey = (key: string) =>
      BUILT_IN_ROLES.find((r) => r.key === key)!.permissions;
    const costLinks = (roleKey: string) =>
      navFor(byKey(roleKey))
        .find((g) => g.group === "Costs")
        ?.items.map((i) => i.href) ?? [];

    expect(costLinks("support")).toEqual([]);
    expect(costLinks("operations")).toEqual([
      "/costs",
      "/costs/explorer",
      "/costs/plans",
    ]);
    expect(costLinks("trust_safety")).toEqual(["/costs/top-accounts"]);
    expect(costLinks("finance")).toEqual([
      "/costs",
      "/costs/explorer",
      "/costs/plans",
      "/costs/top-accounts",
    ]);
    expect(costLinks("owner")).toEqual([
      "/costs",
      "/costs/explorer",
      "/costs/plans",
      "/costs/top-accounts",
    ]);
  });
});
