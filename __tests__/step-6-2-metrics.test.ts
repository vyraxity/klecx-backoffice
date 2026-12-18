import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetMemoryLimits } from "@/server/rate-limit";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx, DEMO_USER_ID } from "@/server/klecx/fake";
import { Refused } from "@/server/authz/permissions";
import {
  getMetrics,
  listLimitHits,
  loadMetricsDashboard,
  loadPersonLimitHits,
} from "@/server/services/metrics";
import {
  MAX_METRICS_DAYS,
  costsHrefForRange,
  parseMetricsRangeParams,
  toKlecxMetricsBounds,
} from "@/lib/metrics/ranges";
import { formatLatencyMs, usdToMicroUsd } from "@/lib/metrics/labels";
import { BUILT_IN_ROLES } from "@/lib/permissions/catalog";
import { navFor } from "@/lib/permissions/nav";
import { resolveAlertLinks } from "@/lib/alerts/kinds";
import { loadOverviewMetrics } from "@/server/services/metrics";

/**
 * Guide Step 6.2 integration tests:
 * - Fake Klecx serves `GET /api/v1/admin/metrics` and `GET /api/v1/admin/limit-hits`
 *   with permission, range (≤ 92 days half-open UTC), filter, cursor, and PII checks.
 * - Backoffice loaders enforce `metrics.read`, audit refusals, and degrade Klecx
 *   errors cleanly to `{ ok: false, error }` with traceable requestId.
 * - Range helpers enforce the 92-day cap and build Costs deep links.
 * - Navigation exposes Operations → Metrics only to roles holding `metrics.read`.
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

describe("metrics range and formatting helpers", () => {
  const now = new Date("2026-12-17T12:00:00Z");

  it("defaults to 30d and enforces the 92-day cap on custom ranges", () => {
    const def = parseMetricsRangeParams({}, now);
    expect(def.preset).toBe("30d");
    expect(def.days).toBe(30);

    const okCustom = parseMetricsRangeParams(
      { from: "2026-11-01", to: "2026-12-15" },
      now
    );
    expect(okCustom.preset).toBe("custom");
    expect(okCustom.days).toBe(45);

    const tooLong = parseMetricsRangeParams(
      { from: "2026-01-01", to: "2026-12-15" },
      now
    );
    expect(tooLong.preset).toBe("30d");
    expect(tooLong.days).toBeLessThanOrEqual(MAX_METRICS_DAYS);
  });

  it("converts inclusive [from, to] to Klecx half-open [from, to+1d)", () => {
    expect(
      toKlecxMetricsBounds({ from: "2026-12-01", to: "2026-12-17" })
    ).toEqual({ from: "2026-12-01", to: "2026-12-18" });
  });

  it("builds Costs deep links with exact UTC from/to dates", () => {
    const presetRange = parseMetricsRangeParams({ preset: "7d" }, now);
    expect(costsHrefForRange("/costs", presetRange)).toBe(
      "/costs?from=2026-12-11&to=2026-12-17"
    );
    expect(
      costsHrefForRange("/costs/explorer", presetRange, { by: "kind" })
    ).toBe("/costs/explorer?from=2026-12-11&to=2026-12-17&by=kind");

    const customRange = parseMetricsRangeParams(
      { from: "2026-12-01", to: "2026-12-10" },
      now
    );
    expect(costsHrefForRange("/costs/plans", customRange)).toBe(
      "/costs/plans?from=2026-12-01&to=2026-12-10"
    );
  });

  it("formats latency and converts USD floats to micro-USD BigInt", () => {
    expect(formatLatencyMs(null)).toBe("—");
    expect(formatLatencyMs(420)).toBe("420 ms");
    expect(formatLatencyMs(1850)).toBe("1.85 s");
    expect(usdToMicroUsd(1.234567)).toBe(1_234_567n);
  });
});

describe("Operations → Metrics service and permissions", () => {
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 6 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const range = { from: weekAgo, to: today };

  it("loads metrics and masked per-person limit hits for operations role (has metrics.read, no users.pii)", async () => {
    const { actor } = await staff(["operations"]);
    const res = await loadMetricsDashboard(actor, { range });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.metrics.generations.total).toBeGreaterThan(0);
    expect(res.data.metrics.daily.length).toBe(7);
    expect(Object.keys(res.data.metrics.latencyMs).length).toBeGreaterThan(0);
    expect(res.data.metrics.searches.monthToDate.freeRequests).toBe(5_000);
    expect(res.data.metrics.funnel.signups).toBeGreaterThan(0);

    expect(res.data.limitHits.hasPii).toBe(false);
    expect(res.data.limitHits.items.length).toBeGreaterThan(0);
    expect(res.data.limitHits.topAccounts.length).toBeGreaterThan(0);
    for (const item of res.data.limitHits.items) {
      expect(item.userName).toBeNull();
      expect(item.userEmail).toContain("•••");
    }
  });

  it("reveals names and full emails in limit hits for owner (holds users.pii)", async () => {
    const { actor } = await staff(["owner"]);
    const hits = await listLimitHits(actor, range);
    expect(hits.hasPii).toBe(true);
    expect(hits.items.length).toBeGreaterThan(0);
    expect(hits.items[0]!.userEmail).not.toContain("•••");
  });

  it("filters limit hits by kind and userId and loads person panel", async () => {
    const { actor } = await staff(["owner"]);
    const filtered = await listLimitHits(actor, {
      ...range,
      kind: "SEARCH_CAP",
      userId: DEMO_USER_ID,
    });
    expect(filtered.items.length).toBeGreaterThan(0);
    expect(
      filtered.items.every(
        (i) => i.kind === "SEARCH_CAP" && i.userId === DEMO_USER_ID
      )
    ).toBe(true);

    const personPanel = await loadPersonLimitHits(actor, DEMO_USER_ID);
    expect(personPanel.ok).toBe(true);
    if (personPanel.ok) {
      expect(personPanel.data.items.length).toBeGreaterThan(0);
    }
  });

  it("refuses staff without metrics.read and audits the refusal", async () => {
    const { actor, admin } = await staff(["support"]);
    await expect(getMetrics(actor, range)).rejects.toThrow(Refused);
    await expect(loadMetricsDashboard(actor, { range })).rejects.toThrow(
      Refused
    );

    const refusals = await db.adminAuditLog.findMany({
      where: { adminId: admin.id, result: "refused" },
    });
    expect(refusals.length).toBeGreaterThanOrEqual(2);
  });

  it("degrades upstream Klecx errors to { ok: false, error } with requestId", async () => {
    const { actor } = await staff(["finance"]);
    // Each GET retries once on 503 and loadMetricsDashboard runs two GETs in parallel.
    fakeKlecx.failNext(503, "metrics_unavailable");
    fakeKlecx.failNext(503, "metrics_unavailable");
    fakeKlecx.failNext(503, "metrics_unavailable");
    fakeKlecx.failNext(503, "metrics_unavailable");
    const res = await loadMetricsDashboard(actor, { range });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.status).toBe(503);
      expect(res.error.requestId).toBeTruthy();
    }
  });
});

describe("Operations → Metrics navigation gating", () => {
  it("shows Metrics only for built-in roles holding metrics.read", () => {
    for (const role of BUILT_IN_ROLES) {
      const labels = navFor(role.permissions).flatMap((g) =>
        g.items.map((i) => i.label)
      );
      if (role.permissions.includes("metrics.read")) {
        expect(labels).toContain("Metrics");
      } else {
        expect(labels).not.toContain("Metrics");
      }
    }
  });
});

describe("Step 6.2 review additions", () => {
  it("the Overview card's loader reads the last 7 UTC days", async () => {
    const { actor } = await staff(["operations"]);
    const res = await loadOverviewMetrics(actor, new Date("2026-12-18T10:00:00Z"));
    expect(res.ok).toBe(true);
    const sent = fakeKlecx.requests.find((r) => r.path.startsWith("/api/v1/admin/metrics"));
    expect(sent?.path).toBe("/api/v1/admin/metrics?from=2026-12-12&to=2026-12-19");
  });

  it("a repeated plan-limit alert links to the person's hits in Metrics, with metrics.read", () => {
    const links = resolveAlertLinks("limit_abuse:usr_x:SEARCH_CAP", { userId: "usr_x" }, new Set(["metrics.read"]));
    expect(links).toEqual([
      { href: "/operations/metrics?userId=usr_x", label: "Plan-limit hits", permission: "metrics.read" },
    ]);
  });
});
