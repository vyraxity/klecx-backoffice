import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { parseEnv, resetEnvForTests } from "@/server/env";
import { Refused } from "@/server/authz/permissions";
import { fakeKlecx } from "@/server/klecx/fake";
import {
  addCostEntry,
  endRecurringCost,
  listCostEntries,
  listCostSettings,
  removeCostEntry,
  saveCostSettings,
  setVendorBudget,
  settingsIn,
} from "@/server/services/cost-entries";
import {
  getMonthlyPnl,
  getVendorOverview,
  fetchCloudinaryUsageNow,
} from "@/server/services/pnl";
import { runCloudinaryUsageJob } from "@/server/jobs/cloudinary-usage";
import { setCloudinaryFetchForTests } from "@/server/cloudinary/usage";
import { navFor } from "@/lib/permissions/nav";
import { getAdminAccess } from "@/server/authz/permissions";
import { GET as cronCloudinary } from "@/app/api/cron/cloudinary-usage/route";

/**
 * Guide Step 3.4: vendor invoices, recurring costs, cost settings, budgets,
 * the Monthly P&L against the fake Klecx, and the daily Cloudinary usage job.
 */

const USD = (n: number) => BigInt(Math.round(n * 1_000_000));
const NOW = new Date("2026-12-11T12:00:00Z");
const saved = { ...process.env };

beforeAll(() => {
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
});
afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  setCloudinaryFetchForTests(null);
  await db.$disconnect();
});
beforeEach(async () => {
  await resetDb();
  fakeKlecx.reset();
  setCloudinaryFetchForTests(null);
  for (const k of [
    "CLOUDINARY_USAGE_CLOUD_NAME",
    "CLOUDINARY_USAGE_API_KEY",
    "CLOUDINARY_USAGE_API_SECRET",
    "CRON_SECRET",
  ])
    delete process.env[k];
  resetEnvForTests();
});

const auditRows = (action: string) =>
  db.adminAuditLog.findMany({
    where: { action },
    orderBy: { createdAt: "asc" },
  });

describe("permissions", () => {
  it("only costs.manage can enter costs, settings and budgets (refusals audited)", async () => {
    const { actor } = await staff(["operations"]); // costs.read only
    await expect(
      addCostEntry(actor, {
        vendor: "vercel",
        kind: "invoice",
        month: "2026-11",
        amountUsd: "20",
      })
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      saveCostSettings(actor, {
        effectiveFrom: "2026-12",
        creemFeePercent: "4",
        creemFeeFixedUsd: "0.4",
        reason: "new rate",
      })
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      setVendorBudget(actor, {
        vendor: "ai_provider",
        effectiveFrom: "2026-12",
        amountUsd: "100",
        reason: "budget",
      })
    ).rejects.toBeInstanceOf(Refused);
    await expect(getVendorOverview(actor)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(fetchCloudinaryUsageNow(actor)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(
      await db.adminAuditLog.count({ where: { result: "refused" } })
    ).toBeGreaterThanOrEqual(5);
    expect(await db.costEntry.count()).toBe(0);
  });

  it("the Monthly P&L needs costs.read", async () => {
    const { actor } = await staff(["support"]);
    await expect(getMonthlyPnl(actor, { now: NOW })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("shows the Costs pages in the nav only with their permission", async () => {
    const hrefs = async (roles: string[]) => {
      const { admin } = await staff(roles);
      const access = await getAdminAccess(admin.id);
      return navFor(access.permissions)
        .flatMap((g) => g.items.map((i) => i.href))
        .filter((h) => h.startsWith("/costs"));
    };
    // Step 3.3's Summary, Explorer, Plans (costs.read) and Top accounts
    // (costs.accounts) come first.
    expect(await hrefs(["finance"])).toEqual([
      "/costs",
      "/costs/explorer",
      "/costs/plans",
      "/costs/top-accounts",
      "/costs/pnl",
      "/costs/vendors",
      "/costs/budgets",
      "/costs/settings",
    ]);
    expect(await hrefs(["operations"])).toEqual([
      "/costs",
      "/costs/explorer",
      "/costs/plans",
      "/costs/pnl",
    ]);
    expect(await hrefs(["support"])).toEqual([]);
  });
});

describe("cost entries", () => {
  it("adds an invoice in another currency, audited without free text", async () => {
    const { actor } = await staff(["finance"]);
    const { id } = await addCostEntry(actor, {
      vendor: "database",
      kind: "invoice",
      month: "2026-11",
      amountUsd: "31.25",
      currency: "ngn",
      originalAmount: "50,000",
      note: "INV-42",
    });
    const row = await db.costEntry.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      amountMicroUsd: USD(31.25),
      currency: "NGN",
      originalAmount: "50000",
      note: "INV-42",
      createdById: actor.id,
    });
    const [a] = await auditRows("cost_entry.created");
    expect(a).toMatchObject({
      adminId: actor.id,
      targetId: id,
      result: "ok",
      permission: "costs.manage",
    });
    expect(a!.metadata).toMatchObject({
      vendor: "database",
      kind: "invoice",
      month: "2026-11",
      amountMicroUsd: 31_250_000,
      currency: "NGN",
    });
    expect(JSON.stringify(a!.metadata)).not.toContain("INV-42");
  });

  it("refuses bad input", async () => {
    const { actor } = await staff(["finance"]);
    const base = {
      vendor: "vercel",
      kind: "invoice" as const,
      month: "2026-11",
      amountUsd: "20",
    };
    await expect(
      addCostEntry(actor, { ...base, vendor: "aws" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      addCostEntry(actor, { ...base, month: "2026-13" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      addCostEntry(actor, { ...base, amountUsd: "-1" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      addCostEntry(actor, { ...base, endMonth: "2026-12" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      addCostEntry(actor, { ...base, kind: "recurring", endMonth: "2026-10" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      addCostEntry(actor, { ...base, currency: "EUR" })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(await db.costEntry.count()).toBe(0);
  });

  it("removes an entry (kept, marked removed) and ends a recurring cost, both audited", async () => {
    const { actor } = await staff(["finance"]);
    const inv = await addCostEntry(actor, {
      vendor: "vercel",
      kind: "invoice",
      month: "2026-11",
      amountUsd: "20",
    });
    const rec = await addCostEntry(actor, {
      vendor: "sentry",
      kind: "recurring",
      month: "2026-01",
      amountUsd: "26",
    });
    await expect(removeCostEntry(actor, inv.id, "")).rejects.toMatchObject({
      code: "invalid",
    });
    await removeCostEntry(actor, inv.id, "Entered twice");
    await expect(removeCostEntry(actor, inv.id, "again")).rejects.toMatchObject(
      { code: "not_found" }
    );
    await expect(
      endRecurringCost(actor, inv.id, "2026-12")
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      endRecurringCost(actor, rec.id, "2025-12")
    ).rejects.toMatchObject({ code: "invalid" });
    await endRecurringCost(actor, rec.id, "2026-11", "Plan cancelled");
    expect(
      await db.costEntry.findUniqueOrThrow({ where: { id: inv.id } })
    ).toMatchObject({ removedById: actor.id });
    expect(
      await db.costEntry.findUniqueOrThrow({ where: { id: rec.id } })
    ).toMatchObject({ endMonth: "2026-11" });
    expect((await listCostEntries()).map((e) => e.id)).toEqual([rec.id]);
    expect((await auditRows("cost_entry.removed"))[0]).toMatchObject({
      reason: "Entered twice",
      result: "ok",
    });
    expect((await auditRows("cost_entry.ended"))[0]).toMatchObject({
      reason: "Plan cancelled",
      result: "ok",
    });
  });
});

describe("cost settings and budgets", () => {
  it("keeps history: each month uses the settings in force then (defaults before the first row)", async () => {
    const { actor } = await staff(["finance"]);
    await saveCostSettings(actor, {
      effectiveFrom: "2026-10",
      creemFeePercent: "4.5",
      creemFeeFixedUsd: "0.5",
      storageUsdPerGb: "0.02",
      reason: "Creem changed its rate",
    });
    await saveCostSettings(actor, {
      effectiveFrom: "2026-12",
      creemFeePercent: "3.9",
      creemFeeFixedUsd: "0.40",
      reason: "Back to the old rate",
    });
    const rows = await listCostSettings();
    expect(settingsIn(rows, "2026-09")).toMatchObject({
      creemFeeBasisPoints: 390,
      creemFeeFixedMicroUsd: 400_000n,
      storageMicroUsdPerGb: null,
    });
    expect(settingsIn(rows, "2026-11")).toMatchObject({
      creemFeeBasisPoints: 450,
      creemFeeFixedMicroUsd: 500_000n,
      storageMicroUsdPerGb: USD(0.02),
    });
    expect(settingsIn(rows, "2027-03")).toMatchObject({
      creemFeeBasisPoints: 390,
    });
    await expect(
      saveCostSettings(actor, {
        effectiveFrom: "2026-12",
        creemFeePercent: "x",
        creemFeeFixedUsd: "0.4",
        reason: "typo",
      })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      saveCostSettings(actor, {
        effectiveFrom: "2026-12",
        creemFeePercent: "4",
        creemFeeFixedUsd: "0.4",
        reason: "",
      })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(await auditRows("cost_settings.updated")).toHaveLength(2);
  });

  it("sets and clears a vendor budget from a month", async () => {
    const { actor } = await staff(["finance"]);
    await setVendorBudget(actor, {
      vendor: "ai_provider",
      effectiveFrom: "2026-11",
      amountUsd: "500",
      reason: "Q4 budget",
    });
    await setVendorBudget(actor, {
      vendor: "ai_provider",
      effectiveFrom: "2026-12",
      amountUsd: "",
      reason: "No budget in December",
    });
    const report = await getVendorOverview(actor, { now: NOW });
    expect(report.months.find((m) => m.month === "2026-11")!.budgets).toEqual({
      ai_provider: USD(500),
    });
    expect(report.months.find((m) => m.month === "2026-12")!.budgets).toEqual(
      {}
    );
    expect(await auditRows("vendor_budget.updated")).toHaveLength(2);
  });
});

describe("Monthly P&L (fake Klecx)", () => {
  it("shows a complete month: revenue, fees, AI estimate vs invoice, fixed costs, contribution", async () => {
    const { actor } = await staff(["finance"]);
    fakeKlecx.setCostMonth("2026-11", {
      grossRevenueMicroUsd: 2_000_000_000,
      taxMicroUsd: 0,
      refundsMicroUsd: 100_000_000,
      paymentCount: 200,
      providerCostMicroUsd: 400_000_000,
    });
    fakeKlecx.setCostMonth("2026-12", { providerCostMicroUsd: 150_000_000 });
    await addCostEntry(actor, {
      vendor: "ai_provider",
      kind: "invoice",
      month: "2026-11",
      amountUsd: "440",
    });
    await addCostEntry(actor, {
      vendor: "vercel",
      kind: "recurring",
      month: "2026-06",
      amountUsd: "20",
    });

    const report = await getMonthlyPnl(actor, { now: NOW });
    expect(report.klecxError).toBeNull();
    expect(report.months).toHaveLength(12);
    expect(report.months[0]!.month).toBe("2026-12");
    const nov = report.months.find((m) => m.month === "2026-11")!;
    expect(nov.complete).toBe(true);
    // Fees: 3.9 % × 2,000 + 200 × 0.40 = 78 + 80.
    expect(nov.fees).toBe(USD(158));
    expect(nov.netRevenue).toBe(USD(2000 - 100 - 158));
    expect(nov.ai).toMatchObject({
      estimate: USD(400),
      invoiced: USD(440),
      amount: USD(440),
      basis: "invoiced",
    });
    expect(nov.contribution).toBe(USD(2000 - 100 - 158 - 440 - 20));

    // December (to date): estimate 150, calibrated ×1.1 = 165 only when asked.
    const dec = report.months[0]!;
    expect(dec.complete).toBe(false);
    expect(dec.ai).toMatchObject({
      amount: USD(150),
      calibrated: USD(165),
      basis: "estimated",
    });
    const calibrated = await getMonthlyPnl(actor, {
      now: NOW,
      calibrate: true,
    });
    expect(calibrated.months[0]!.ai).toMatchObject({
      amount: USD(165),
      basis: "calibrated",
    });

    // One summary call per month to date (each signed for its own range) and one snapshot.
    const paths = fakeKlecx.requests
      .filter((r) => r.status === 200)
      .map((r) => r.path);
    expect(paths).toContain(
      "/api/v1/admin/costs/summary?from=2026-12-01&to=2026-12-11"
    );
    expect(paths).toContain(
      "/api/v1/admin/costs/summary?from=2026-11-01&to=2026-11-30"
    );
    expect(paths).toContain(
      "/api/v1/admin/usage/snapshot?from=2026-01-01&to=2026-12-11"
    );
  });

  it("falls back to Klecx's stored bytes × $/GB for Cloudinary", async () => {
    const { actor } = await staff(["finance"]);
    await saveCostSettings(actor, {
      effectiveFrom: "2026-01",
      creemFeePercent: "3.9",
      creemFeeFixedUsd: "0.4",
      storageUsdPerGb: "0.10",
      reason: "storage rate",
    });
    fakeKlecx.setStoredBytes("2026-11-10", 10_000_000_000);
    fakeKlecx.setStoredBytes("2026-11-20", 30_000_000_000);
    const report = await getMonthlyPnl(actor, { now: NOW });
    const nov = report.months.find((m) => m.month === "2026-11")!;
    expect(nov.others.find((o) => o.vendor === "cloudinary")).toMatchObject({
      amount: USD(2),
      estimateSource: "storage_rate",
    });
  });

  it("still shows entries when Klecx fails, with the error", async () => {
    const { actor } = await staff(["finance"]);
    await addCostEntry(actor, {
      vendor: "vercel",
      kind: "invoice",
      month: "2026-11",
      amountUsd: "20",
    });
    for (let i = 0; i < 30; i++) fakeKlecx.failNext(500);
    const report = await getMonthlyPnl(actor, { now: NOW });
    expect(report.klecxError).toMatchObject({ status: 500 });
    const nov = report.months.find((m) => m.month === "2026-11")!;
    expect(nov.grossRevenue).toBeNull();
    expect(nov.otherVendorsTotal).toBe(USD(20));
  });

  it("explains a missing costs.read for someone with only costs.manage", async () => {
    const { actor } = await staff(["finance"]);
    const limited = {
      ...actor,
      access: {
        ...actor.access,
        permissions: new Set(["costs.manage" as const]),
      },
    };
    const report = await getVendorOverview(limited, { now: NOW });
    expect(report.klecxError).toMatchObject({ code: "forbidden" });
  });
});

describe("environment", () => {
  const base = {
    APP_ENV: "local",
    APP_URL: "http://localhost:3200",
    DATABASE_URL:
      "postgresql://postgres:postgres@localhost:55432/backoffice_ci",
    BETTER_AUTH_SECRET: "test-dummy-auth-secret-at-least-32-chars!",
  };
  it("takes the three Cloudinary usage variables together or not at all", () => {
    expect(() => parseEnv(base)).not.toThrow();
    expect(() =>
      parseEnv({
        ...base,
        CLOUDINARY_USAGE_CLOUD_NAME: "c",
        CLOUDINARY_USAGE_API_KEY: "12345",
        CLOUDINARY_USAGE_API_SECRET: "abcdef",
      })
    ).not.toThrow();
    expect(() =>
      parseEnv({ ...base, CLOUDINARY_USAGE_CLOUD_NAME: "c" })
    ).toThrow(/CLOUDINARY_USAGE_API_KEY: is required/);
  });
  it("needs a CRON_SECRET of at least 16 characters", () => {
    expect(() => parseEnv({ ...base, CRON_SECRET: "short" })).toThrow(
      /CRON_SECRET/
    );
  });
});

describe("Cloudinary usage job", () => {
  function configure() {
    process.env.CLOUDINARY_USAGE_CLOUD_NAME = "klecx-test";
    process.env.CLOUDINARY_USAGE_API_KEY = "yyyyyyyyyyyy";
    process.env.CLOUDINARY_USAGE_API_SECRET = "xxxxxxxxxxxx";
    resetEnvForTests();
  }
  const answer =
    (body: unknown, status = 200) =>
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });

  it("skips quietly when not configured", async () => {
    expect(await runCloudinaryUsageJob({ now: NOW })).toEqual({
      status: "skipped",
      reason: "not_configured",
    });
    expect(await db.cloudinaryUsageDaily.count()).toBe(0);
  });

  it("records the day's usage and the month's estimate (credits × price), once per month, audited", async () => {
    configure();
    const { actor } = await staff(["finance"]);
    await saveCostSettings(actor, {
      effectiveFrom: "2026-01",
      creemFeePercent: "3.9",
      creemFeeFixedUsd: "0.4",
      cloudinaryUsdPerCredit: "4",
      reason: "plan price",
    });
    const calls: { url: string; auth: string | null }[] = [];
    setCloudinaryFetchForTests(async (url, init) => {
      calls.push({ url, auth: new Headers(init.headers).get("authorization") });
      return answer({
        plan: "Plus",
        credits: { usage: 12.5, limit: 225 },
        storage: { usage: 5_000_000_000, credits_usage: 5 },
        bandwidth: { usage: 7_000_000_000, credits_usage: 7 },
        transformations: { usage: 500, credits_usage: 0.5 },
        objects: { usage: 1_000 },
      })();
    });
    expect(await runCloudinaryUsageJob({ now: NOW })).toMatchObject({
      status: "ok",
      estimateMicroUsd: 50_000_000,
      basis: "credits",
    });
    expect(calls[0]!.url).toBe(
      "https://api.cloudinary.com/v1_1/klecx-test/usage"
    );
    expect(calls[0]!.auth).toBe(
      `Basic ${Buffer.from("yyyyyyyyyyyy:xxxxxxxxxxxx").toString("base64")}`
    );
    // A second run the same month updates the same estimate.
    await runCloudinaryUsageJob({ now: new Date("2026-12-12T04:17:00Z") });
    const entries = await db.costEntry.findMany({
      where: { source: "cloudinary_usage" },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      vendorId: "cloudinary",
      month: "2026-12",
      kind: "estimate",
      amountMicroUsd: USD(50),
    });
    expect(await db.cloudinaryUsageDaily.count()).toBe(2);
    expect(await db.cloudinaryUsageDaily.findFirst()).toMatchObject({
      plan: "Plus",
      creditsUsed: 12.5,
      storageBytes: 5_000_000_000n,
    });
    expect(await auditRows("cost.cloudinary_usage_recorded")).toHaveLength(2);

    // The P&L uses it for December.
    const report = await getMonthlyPnl(actor, { now: NOW });
    expect(
      report.months[0]!.others.find((o) => o.vendor === "cloudinary")
    ).toMatchObject({ amount: USD(50), estimateSource: "cloudinary_usage" });
  });

  it("reports a refused key without storing anything", async () => {
    configure();
    setCloudinaryFetchForTests(answer({ error: { message: "nope" } }, 401));
    expect(await runCloudinaryUsageJob({ now: NOW })).toEqual({
      status: "failed",
      reason: "refused",
      httpStatus: 401,
    });
    expect(await db.cloudinaryUsageDaily.count()).toBe(0);
    expect(
      (await auditRows("cost.cloudinary_usage_recorded"))[0]
    ).toMatchObject({ result: "error" });
  });

  it("the cron route refuses calls without CRON_SECRET, and runs with it", async () => {
    const call = (auth?: string) =>
      cronCloudinary(
        new Request("http://localhost:3200/api/cron/cloudinary-usage", {
          headers: auth ? { authorization: auth } : {},
        })
      );
    expect((await call("Bearer anything")).status).toBe(401); // no secret configured
    process.env.CRON_SECRET = "a-cron-secret-for-tests";
    resetEnvForTests();
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-for-tests")).status).toBe(401);
    const ok = await call("Bearer a-cron-secret-for-tests");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      status: "skipped",
      reason: "not_configured",
    });
  });
});
