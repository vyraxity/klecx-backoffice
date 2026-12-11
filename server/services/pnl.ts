import "server-only";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import {
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import {
  budgetIn,
  listBudgets,
  listCostEntries,
  listCostSettings,
  settingsIn,
} from "@/server/services/cost-entries";
import {
  runCloudinaryUsageJob,
  type CloudinaryJobResult,
} from "@/server/jobs/cloudinary-usage";
import {
  klecxCostSummarySchema,
  klecxUsageSnapshotSchema,
  type KlecxUsageSnapshot,
} from "@/lib/schemas/klecx/cost-summary";
import { buildPnl, type KlecxMonth, type MonthPnl } from "@/lib/costs/pnl";
import { monthOf, monthRangeUntil, monthsBack } from "@/lib/costs/months";

/**
 * Costs → Monthly P&L and Vendors & invoices (guide Step 3.4, A5 §4–6).
 * Revenue, refunds and the AI estimate come from Klecx (`/costs/summary`, one
 * call per month; `/usage/snapshot` for stored bytes); invoices, recurring
 * costs, settings and budgets from the backoffice database.
 */

export const PNL_MONTHS = 12;

export type PnlReport = {
  months: MonthPnl[];
  /** Why Klecx's numbers are missing (null when they came). */
  klecxError: KlecxErrorView | { code: "forbidden"; message: string } | null;
  calibrate: boolean;
  generatedAt: string;
};

const n = (v: number) => BigInt(Math.round(v));

function avgStoredBytesByMonth(
  snapshot: KlecxUsageSnapshot | null
): Map<string, bigint> {
  const out = new Map<string, { total: bigint; days: bigint }>();
  for (const d of snapshot?.days ?? []) {
    if (!d.captured || !d.storage) continue;
    const m = d.day.slice(0, 7);
    const cur = out.get(m) ?? { total: 0n, days: 0n };
    cur.total += n(d.storage.totalBytes);
    cur.days += 1n;
    out.set(m, cur);
  }
  return new Map([...out].map(([m, v]) => [m, v.total / v.days]));
}

async function klecxMonths(
  actor: Actor,
  ranges: { month: string; from: string; to: string }[]
): Promise<{
  byMonth: Map<string, KlecxMonth>;
  error: PnlReport["klecxError"];
}> {
  const klecx = await klecxFor(actor);
  try {
    const [summaries, snapshot] = await Promise.all([
      Promise.all(
        ranges.map((r) =>
          klecx.get(
            `/api/v1/admin/costs/summary?from=${r.from}&to=${r.to}`,
            klecxCostSummarySchema
          )
        )
      ),
      ranges.length
        ? klecx.get(
            `/api/v1/admin/usage/snapshot?from=${ranges[ranges.length - 1]!.from}&to=${ranges[0]!.to}`,
            klecxUsageSnapshotSchema
          )
        : Promise.resolve(null),
    ]);
    const stored = avgStoredBytesByMonth(snapshot);
    const byMonth = new Map<string, KlecxMonth>();
    ranges.forEach((r, i) => {
      const c = summaries[i]!.current;
      byMonth.set(r.month, {
        grossRevenueMicroUsd: n(c.grossRevenueMicroUsd),
        taxMicroUsd: n(c.taxMicroUsd),
        refundsMicroUsd: n(c.refundsMicroUsd),
        providerFeeMicroUsd:
          c.providerFeeMicroUsd === null ? null : n(c.providerFeeMicroUsd),
        paymentCount: c.paymentCount,
        providerCostMicroUsd: n(c.providerCostMicroUsd),
        searches: c.searches,
        searchQueries: c.searchQueries,
        realizedValueMicroUsd: n(c.realizedValueMicroUsd),
        breakageMicroUsd: n(c.breakageMicroUsd),
        creditsCharged: c.creditsCharged,
        avgStoredBytes: stored.get(r.month) ?? null,
      });
    });
    return { byMonth, error: null };
  } catch (err) {
    if (err instanceof KlecxError)
      return { byMonth: new Map(), error: err.toView() };
    if (err instanceof Refused && err.code === "forbidden")
      return {
        byMonth: new Map(),
        error: {
          code: "forbidden",
          message:
            "Klecx's revenue and AI estimates need the costs.read permission.",
        },
      };
    throw err;
  }
}

/** The last `count` months' P&L, newest first (current month included, to today). */
async function computePnl(
  actor: Actor,
  opts: { calibrate?: boolean; now?: Date; count?: number }
): Promise<PnlReport> {
  const now = opts.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const months = monthsBack(monthOf(now), opts.count ?? PNL_MONTHS);
  const ranges = months.flatMap((month) => {
    const r = monthRangeUntil(month, today);
    return r ? [{ month, ...r }] : [];
  });
  const [{ byMonth, error }, entries, settings, budgets] = await Promise.all([
    klecxMonths(actor, ranges),
    listCostEntries(),
    listCostSettings(),
    listBudgets(),
  ]);
  const calibrate = opts.calibrate ?? false;
  return {
    months: buildPnl({
      months: ranges.map((r) => ({
        month: r.month,
        complete: r.complete,
        klecx: byMonth.get(r.month) ?? null,
      })),
      entries,
      settingsFor: (m) => settingsIn(settings, m),
      budgetFor: (v, m) => budgetIn(budgets, v, m),
      calibrate,
    }),
    klecxError: error,
    calibrate,
    generatedAt: now.toISOString(),
  };
}

/** Costs → Monthly P&L (`costs.read`). */
export async function getMonthlyPnl(
  actor: Actor,
  opts: { calibrate?: boolean; now?: Date } = {}
): Promise<PnlReport> {
  await authorize(actor, "costs.read", { action: "costs.pnl_viewed" });
  return computePnl(actor, opts);
}

/** Costs → Vendors & invoices (`costs.manage`): the same months, for estimated vs invoiced per vendor. */
export async function getVendorOverview(
  actor: Actor,
  opts: { now?: Date } = {}
): Promise<PnlReport> {
  await authorize(actor, "costs.manage", { action: "costs.vendors_viewed" });
  return computePnl(actor, { ...opts, calibrate: false });
}

/** "Fetch usage now" on the Cloudinary vendor page (`costs.manage`). */
export async function fetchCloudinaryUsageNow(
  actor: Actor
): Promise<CloudinaryJobResult> {
  await authorize(actor, "costs.manage", {
    action: "cost.cloudinary_usage_recorded",
    targetType: "vendor",
    targetId: "cloudinary",
  });
  return runCloudinaryUsageJob({
    adminId: actor.id,
    requestId: actor.requestId,
  });
}
