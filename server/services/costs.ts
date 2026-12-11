import "server-only";
import type { Actor } from "@/server/authz/permissions";
import {
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import {
  klecxCostBreakdownSchema,
  klecxCostSummarySchema,
  klecxCostTimeseriesSchema,
  klecxCostUnitEconomicsSchema,
  klecxTopAccountsSchema,
  klecxUsageSnapshotSchema,
  type KlecxCostBreakdown,
  type KlecxCostBreakdownBy,
  type KlecxCostSummary,
  type KlecxCostTimeseries,
  type KlecxCostUnitEconomics,
  type KlecxTopAccounts,
  type KlecxUsageSnapshot,
} from "@/lib/schemas/klecx/costs";
import {
  costRangeQuery,
  lastNDaysUtcRange,
  monthToDateUtcRange,
} from "@/lib/costs/ranges";
import { labelForGroupKey, totalTokensOf } from "@/lib/costs/labels";
import { sortBreakdownRows, type ExplorerSortKey } from "@/lib/costs/explorer";
import { buildCsv } from "@/lib/format/csv";
import { paymentFeeEstimate } from "@/lib/costs/pnl";
import { listCostSettings, settingsIn } from "@/server/services/cost-entries";
import { formatMicroUsd } from "@/lib/format/money";

/**
 * Server-side data loaders for Overview and the Costs screens (Step 3.3).
 *
 * All reads go through `klecxFor(actor)` (signed per-request Ed25519 token,
 * permission checked before sending and again by Klecx, response validated
 * with zod). `KlecxError` is converted to `KlecxErrorView` so pages can render
 * `<ErrorState>` with the traceable request id; `Refused` always propagates.
 */

export type CostLoadResult<T> =
  { ok: true; data: T } | { ok: false; error: KlecxErrorView };

async function runKlecxLoad<T>(
  fn: () => Promise<T>
): Promise<CostLoadResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof KlecxError) {
      return { ok: false, error: err.toView() };
    }
    throw err;
  }
}

/** Net revenue after the payment provider's fee, for one period (A5 §4). */
export type NetRevenue = {
  /** Creem's fee: as reported by Klecx when it ever is, else the configured rate (Step 3.4). */
  feeMicroUsd: bigint;
  feeReported: boolean;
  /** Ex-tax gross − refunds − fee. */
  netMicroUsd: bigint;
};

type RevenuePeriod = KlecxCostSummary["current"];

/** Same fee rule as the Monthly P&L (`buildPnl`), with the cost settings in force in the period's last month. */
export function netRevenueOf(
  period: RevenuePeriod,
  settings: Parameters<typeof paymentFeeEstimate>[1]
): NetRevenue {
  const reported = period.providerFeeMicroUsd !== null;
  const fee = reported
    ? BigInt(Math.round(period.providerFeeMicroUsd!))
    : paymentFeeEstimate(
        {
          grossMicroUsd: BigInt(Math.round(period.grossRevenueMicroUsd)),
          taxMicroUsd: BigInt(Math.round(period.taxMicroUsd)),
          paymentCount: period.paymentCount,
        },
        settings
      );
  return {
    feeMicroUsd: fee,
    feeReported: reported,
    netMicroUsd: BigInt(Math.round(period.netRevenueBeforeFeesMicroUsd)) - fee,
  };
}

async function netRevenueFor(
  summary: KlecxCostSummary
): Promise<{ current: NetRevenue; previous: NetRevenue }> {
  const rows = await listCostSettings();
  return {
    current: netRevenueOf(
      summary.current,
      settingsIn(rows, summary.current.to.slice(0, 7))
    ),
    previous: netRevenueOf(
      summary.previous,
      settingsIn(rows, summary.previous.to.slice(0, 7))
    ),
  };
}

export type OverviewCostData = {
  summary: KlecxCostSummary;
  snapshot: KlecxUsageSnapshot;
  netRevenue: { current: NetRevenue; previous: NetRevenue };
};

/** Month-to-date cost summary + latest paying-accounts snapshot for Overview (`costs.read`). */
export async function loadOverviewCostData(
  actor: Actor,
  now = new Date()
): Promise<CostLoadResult<OverviewCostData>> {
  const klecx = await klecxFor(actor);
  const mtd = monthToDateUtcRange(now);
  const qs = costRangeQuery(mtd);
  return runKlecxLoad(async () => {
    const [summary, snapshot] = await Promise.all([
      klecx.get(`/api/v1/admin/costs/summary?${qs}`, klecxCostSummarySchema),
      klecx.get(`/api/v1/admin/usage/snapshot?${qs}`, klecxUsageSnapshotSchema),
    ]);
    return { summary, snapshot, netRevenue: await netRevenueFor(summary) };
  });
}

export type CostSummaryPageData = {
  summary: KlecxCostSummary;
  timeseries: KlecxCostTimeseries;
  netRevenue: { current: NetRevenue; previous: NetRevenue };
};

/** Data for Costs → Summary (`costs.read`). */
export async function loadCostSummaryData(
  actor: Actor,
  range: { from: string; to: string }
): Promise<CostLoadResult<CostSummaryPageData>> {
  const klecx = await klecxFor(actor);
  const qs = costRangeQuery(range);
  return runKlecxLoad(async () => {
    const [summary, timeseries] = await Promise.all([
      klecx.get(`/api/v1/admin/costs/summary?${qs}`, klecxCostSummarySchema),
      klecx.get(
        `/api/v1/admin/costs/timeseries?${qs}&groupBy=kind`,
        klecxCostTimeseriesSchema
      ),
    ]);
    return { summary, timeseries, netRevenue: await netRevenueFor(summary) };
  });
}

export type CostExplorerPageData = {
  breakdown: KlecxCostBreakdown;
  timeseries: KlecxCostTimeseries;
};

/** Data for Costs → Explorer (`costs.read`). */
export async function loadCostExplorerData(
  actor: Actor,
  range: { from: string; to: string },
  by: KlecxCostBreakdownBy
): Promise<CostLoadResult<CostExplorerPageData>> {
  const klecx = await klecxFor(actor);
  const qs = costRangeQuery(range);
  return runKlecxLoad(async () => {
    const [breakdown, timeseries] = await Promise.all([
      klecx.get(
        `/api/v1/admin/costs/breakdown?${qs}&by=${encodeURIComponent(by)}`,
        klecxCostBreakdownSchema
      ),
      klecx.get(
        `/api/v1/admin/costs/timeseries?${qs}&groupBy=${encodeURIComponent(by)}`,
        klecxCostTimeseriesSchema
      ),
    ]);
    return { breakdown, timeseries };
  });
}

export type CostPlansPageData = {
  unitEconomics: KlecxCostUnitEconomics;
  /** Last 30 days' unit economics + model breakdown for the browser What-if box. */
  whatIfBaseline: {
    unitEconomics: KlecxCostUnitEconomics;
    modelBreakdown: KlecxCostBreakdown;
  };
};

/** Data for Costs → Plans / Unit economics (`costs.read`). */
export async function loadCostPlansData(
  actor: Actor,
  range: { from: string; to: string },
  now = new Date()
): Promise<CostLoadResult<CostPlansPageData>> {
  const klecx = await klecxFor(actor);
  const qs = costRangeQuery(range);
  const last30 = lastNDaysUtcRange(30, now);
  const last30Qs = costRangeQuery(last30);
  const sameAsLast30 = range.from === last30.from && range.to === last30.to;

  return runKlecxLoad(async () => {
    if (sameAsLast30) {
      const [unitEconomics, modelBreakdown] = await Promise.all([
        klecx.get(
          `/api/v1/admin/costs/unit-economics?${qs}`,
          klecxCostUnitEconomicsSchema
        ),
        klecx.get(
          `/api/v1/admin/costs/breakdown?${qs}&by=model`,
          klecxCostBreakdownSchema
        ),
      ]);
      return {
        unitEconomics,
        whatIfBaseline: { unitEconomics, modelBreakdown },
      };
    }

    const [unitEconomics, baselineUnit, modelBreakdown] = await Promise.all([
      klecx.get(
        `/api/v1/admin/costs/unit-economics?${qs}`,
        klecxCostUnitEconomicsSchema
      ),
      klecx.get(
        `/api/v1/admin/costs/unit-economics?${last30Qs}`,
        klecxCostUnitEconomicsSchema
      ),
      klecx.get(
        `/api/v1/admin/costs/breakdown?${last30Qs}&by=model`,
        klecxCostBreakdownSchema
      ),
    ]);
    return {
      unitEconomics,
      whatIfBaseline: { unitEconomics: baselineUnit, modelBreakdown },
    };
  });
}

/** Data for Costs → Top accounts (`costs.accounts`). */
export async function loadTopAccountsData(
  actor: Actor,
  range: { from: string; to: string },
  limit = 50
): Promise<CostLoadResult<KlecxTopAccounts>> {
  const klecx = await klecxFor(actor);
  const qs = costRangeQuery(range);
  return runKlecxLoad(() =>
    klecx.get(
      `/api/v1/admin/costs/top-accounts?${qs}&limit=${limit}`,
      klecxTopAccountsSchema
    )
  );
}

/** Builds a formula-safe CSV for Costs → Explorer (`costs.read`). */
export async function exportCostBreakdownCsv(
  actor: Actor,
  range: { from: string; to: string },
  by: KlecxCostBreakdownBy,
  sort: { key: ExplorerSortKey; dir: "asc" | "desc" } = {
    key: "providerCost",
    dir: "desc",
  }
): Promise<{ csv: string; rows: number; filename: string }> {
  const klecx = await klecxFor(actor);
  const qs = costRangeQuery(range);
  const breakdown = await klecx.get(
    `/api/v1/admin/costs/breakdown?${qs}&by=${encodeURIComponent(by)}`,
    klecxCostBreakdownSchema
  );
  const sorted = sortBreakdownRows(breakdown.rows, sort.key, sort.dir);
  const headers = [
    "group_by",
    "key",
    "label",
    "from_utc",
    "to_utc",
    "calls",
    "failed_calls",
    "provider_cost_usd_estimated",
    "provider_cost_micro_usd",
    "cost_share_pct",
    "credits_charged",
    "list_value_usd",
    "realized_value_usd",
    "call_margin_usd_estimated",
    "call_margin_pct_estimated",
    "avg_cost_per_call_usd_estimated",
    "cost_per_1k_output_tokens_usd_estimated",
    "input_tokens",
    "output_tokens",
    "thought_tokens",
    "audio_input_tokens",
    "total_tokens",
    "searches",
    "search_queries",
    "audio_seconds",
    "images",
  ] as const;

  const dataRows = sorted.map((r) => [
    by,
    r.key,
    labelForGroupKey(by, r.key),
    breakdown.range.from,
    breakdown.range.to,
    r.calls,
    r.failedCalls,
    formatMicroUsd(BigInt(Math.round(r.providerCostMicroUsd)), {
      precision: "exact",
    }),
    r.providerCostMicroUsd,
    r.costSharePct !== null ? (r.costSharePct * 100).toFixed(2) : "",
    r.creditsCharged,
    formatMicroUsd(BigInt(Math.round(r.listValueMicroUsd)), {
      precision: "exact",
    }),
    formatMicroUsd(BigInt(Math.round(r.realizedValueMicroUsd)), {
      precision: "exact",
    }),
    formatMicroUsd(BigInt(Math.round(r.marginMicroUsd)), {
      precision: "exact",
    }),
    r.marginPct !== null ? (r.marginPct * 100).toFixed(2) : "",
    r.avgCostPerCallMicroUsd !== null
      ? formatMicroUsd(BigInt(Math.round(r.avgCostPerCallMicroUsd)), {
          precision: "exact",
        })
      : "",
    r.costPer1kOutputTokensMicroUsd !== null
      ? formatMicroUsd(BigInt(Math.round(r.costPer1kOutputTokensMicroUsd)), {
          precision: "exact",
        })
      : "",
    r.inputTokens,
    r.outputTokens,
    r.thoughtTokens,
    r.audioInputTokens,
    totalTokensOf(r),
    r.searches,
    r.searchQueries,
    r.audioSeconds,
    r.images,
  ]);

  return {
    csv: buildCsv(headers, dataRows),
    rows: dataRows.length,
    filename: `klecx-costs-${by}-${breakdown.range.from}-to-${breakdown.range.to}.csv`,
  };
}
