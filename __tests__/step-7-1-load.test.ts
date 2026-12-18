import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import type { Actor } from "@/server/authz/permissions";
import {
  loadCostExplorerData,
  loadCostPlansData,
  loadCostSummaryData,
  loadOverviewCostData,
  loadTopAccountsData,
} from "@/server/services/costs";
import { loadMetricsDashboard } from "@/server/services/metrics";
import { getMonthlyPnl } from "@/server/services/pnl";

/**
 * Guide Step 7.1 — load: the backoffice's part of building the cost and
 * metrics pages (signing each Klecx call, checking each answer against its
 * schema, the P&L and net-revenue math) over the longest range each page
 * allows (366 days for costs, 92 for metrics) stays well under 1 s, against
 * the in-process fake Klecx. Klecx's own time is measured on its side (its
 * Step 3.2 test: cost routes < 300 ms over a seeded year; its Step 7.1 test:
 * metrics over a seeded year < 1 s).
 */

const saved = { ...process.env };
let actor: Actor;

beforeAll(async () => {
  await resetDb();
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
  fakeKlecx.reset();
  actor = (await staff(["owner"])).actor;
});

afterAll(async () => {
  process.env = saved;
  resetEnvForTests();
  await db.$disconnect();
});

const YEAR = { from: "2025-12-18", to: "2026-12-18" };
const QUARTER = { from: "2026-09-18", to: "2026-12-18" };
const NOW = new Date("2026-12-18T12:00:00Z");

async function timed<T>(fn: () => Promise<T>) {
  await fn(); // warm-up
  const t0 = performance.now();
  const out = await fn();
  return { out, ms: performance.now() - t0 };
}

describe("Step 7.1 — cost and metrics pages over their longest range", () => {
  it.each([
    ["Overview cost cards", () => loadOverviewCostData(actor, NOW)],
    ["Costs → Summary, a year", () => loadCostSummaryData(actor, YEAR)],
    ["Costs → Explorer by model, a year", () => loadCostExplorerData(actor, YEAR, "model")],
    ["Costs → Plans, a year", () => loadCostPlansData(actor, YEAR, NOW)],
    ["Costs → Top accounts, a year", () => loadTopAccountsData(actor, YEAR)],
    ["Costs → Monthly P&L (12 months)", () => getMonthlyPnl(actor, { now: NOW, calibrate: true })],
    ["Operations → Metrics, 92 days", () => loadMetricsDashboard(actor, { range: QUARTER })],
  ] as [string, () => Promise<unknown>][])("%s", async (_name, load) => {
    const { out, ms } = await timed(load);
    if (out && typeof out === "object" && "ok" in out) expect((out as { ok: boolean }).ok).toBe(true);
    expect({ ms: Math.round(ms), under1s: ms < 1000 }).toMatchObject({ under1s: true });
  });
});
