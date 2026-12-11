import "server-only";
import type {
  KlecxCostBreakdown,
  KlecxCostBreakdownBy,
  KlecxCostGroupBy,
  KlecxCostMetrics,
  KlecxCostSummary,
  KlecxCostTimeseries,
  KlecxCostUnitEconomics,
  KlecxTopAccounts,
  KlecxUsageSnapshot,
  KlecxUserCosts,
} from "@/lib/schemas/klecx/costs";

/**
 * Deterministic in-process fake data and handlers for Klecx's Step 3.2 cost
 * and usage snapshot routes (used by `server/klecx/fake.ts`).
 *
 * Mirrors Klecx's validation rules (`from <= to`, max 366 days, default 30 UTC
 * days) and privacy contract (`email: null` when `users.pii` isn't in `perms`).
 */

const DAY_MS = 86_400_000;
const MAX_DAYS = 366;
const DEFAULT_DAYS = 30;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export type FakeRangeResult =
  | { ok: true; from: string; to: string; days: number; dates: string[] }
  | { ok: false; code: string; message: string };

function formatUtcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseUtcDay(raw: string): Date | null {
  if (!DAY_RE.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || formatUtcDay(d) !== raw) return null;
  return d;
}

export function resolveFakeRange(
  query: URLSearchParams,
  now = new Date()
): FakeRangeResult {
  const todayStr = formatUtcDay(now);
  const today = new Date(`${todayStr}T00:00:00.000Z`);

  const rawTo = query.get("to");
  const rawFrom = query.get("from");

  const end = rawTo ? parseUtcDay(rawTo) : today;
  if (!end) return { ok: false, code: "invalid_range", message: "Invalid to date" };

  const start = rawFrom
    ? parseUtcDay(rawFrom)
    : new Date(end.getTime() - (DEFAULT_DAYS - 1) * DAY_MS);
  if (!start)
    return { ok: false, code: "invalid_range", message: "Invalid from date" };

  if (end < start) {
    return {
      ok: false,
      code: "invalid_range",
      message: "`to` must not be before `from`",
    };
  }
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  if (days > MAX_DAYS) {
    return {
      ok: false,
      code: "range_too_long",
      message: `At most ${MAX_DAYS} days`,
    };
  }
  const dates: string[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
    dates.push(formatUtcDay(new Date(t)));
  }
  return { ok: true, from: formatUtcDay(start), to: formatUtcDay(end), days, dates };
}

function roundRatio(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function emptyMetrics(): KlecxCostMetrics {
  return {
    calls: 0,
    failedCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    audioInputTokens: 0,
    searches: 0,
    searchQueries: 0,
    audioSeconds: 0,
    images: 0,
    providerCostMicroUsd: 0,
    creditsCharged: 0,
    listValueMicroUsd: 0,
    realizedValueMicroUsd: 0,
    marginMicroUsd: 0,
  };
}

function addMetrics(target: KlecxCostMetrics, add: KlecxCostMetrics): void {
  target.calls += add.calls;
  target.failedCalls += add.failedCalls;
  target.inputTokens += add.inputTokens;
  target.outputTokens += add.outputTokens;
  target.thoughtTokens += add.thoughtTokens;
  target.audioInputTokens += add.audioInputTokens;
  target.searches += add.searches;
  target.searchQueries += add.searchQueries;
  target.audioSeconds =
    Math.round((target.audioSeconds + add.audioSeconds) * 100) / 100;
  target.images += add.images;
  target.providerCostMicroUsd += add.providerCostMicroUsd;
  target.creditsCharged += add.creditsCharged;
  target.listValueMicroUsd += add.listValueMicroUsd;
  target.realizedValueMicroUsd += add.realizedValueMicroUsd;
  target.marginMicroUsd =
    target.realizedValueMicroUsd - target.providerCostMicroUsd;
}

type SyntheticSlice = {
  kind: string;
  model: string;
  plan: "FREE" | "LITE" | "STANDARD" | "PRO";
  base: Omit<KlecxCostMetrics, "marginMicroUsd">;
};

/**
 * Deterministic daily AI slices reflecting Klecx's real kinds, models, and
 * plans (guide A5: Free has $0 realized value; paid plans realize revenue).
 */
const DAILY_SLICES: readonly SyntheticSlice[] = [
  {
    kind: "TEXT",
    model: "text-standard",
    plan: "STANDARD",
    base: {
      calls: 420,
      failedCalls: 4,
      inputTokens: 1_100_000,
      outputTokens: 540_000,
      thoughtTokens: 120_000,
      audioInputTokens: 0,
      searches: 48,
      searchQueries: 72,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 4_308_000, // ~$4.31/day
      creditsCharged: 2_650,
      listValueMicroUsd: 5_300_000,
      realizedValueMicroUsd: 14_707_500, // ~$0.00555/cr
    },
  },
  {
    kind: "TEXT",
    model: "text-economy",
    plan: "LITE",
    base: {
      calls: 510,
      failedCalls: 3,
      inputTokens: 1_250_000,
      outputTokens: 610_000,
      thoughtTokens: 40_000,
      audioInputTokens: 0,
      searches: 32,
      searchQueries: 44,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 1_903_500,
      creditsCharged: 1_180,
      listValueMicroUsd: 2_360_000,
      realizedValueMicroUsd: 7_360_250, // ~$0.0062375/cr
    },
  },
  {
    kind: "TEXT",
    model: "text-economy",
    plan: "FREE",
    base: {
      calls: 360,
      failedCalls: 5,
      inputTokens: 800_000,
      outputTokens: 380_000,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 18,
      searchQueries: 22,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 1_078_000,
      creditsCharged: 720,
      listValueMicroUsd: 1_440_000,
      realizedValueMicroUsd: 0, // Free plan credits realize $0 (A5)
    },
  },
  {
    kind: "ANNOTATION_REPLY",
    model: "text-standard",
    plan: "PRO",
    base: {
      calls: 190,
      failedCalls: 1,
      inputTokens: 640_000,
      outputTokens: 290_000,
      thoughtTokens: 60_000,
      audioInputTokens: 0,
      searches: 12,
      searchQueries: 16,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 2_016_500,
      creditsCharged: 1_480,
      listValueMicroUsd: 2_960_000,
      realizedValueMicroUsd: 7_184_340, // ~$0.004854/cr
    },
  },
  {
    kind: "DOCUMENT_REVIEW",
    model: "text-standard",
    plan: "PRO",
    base: {
      calls: 35,
      failedCalls: 1,
      inputTokens: 480_000,
      outputTokens: 160_000,
      thoughtTokens: 40_000,
      audioInputTokens: 0,
      searches: 0,
      searchQueries: 0,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 1_110_000,
      creditsCharged: 860,
      listValueMicroUsd: 1_720_000,
      realizedValueMicroUsd: 4_174_680,
    },
  },
  {
    kind: "IMAGE",
    model: "image-standard",
    plan: "STANDARD",
    base: {
      calls: 42,
      failedCalls: 2,
      inputTokens: 0,
      outputTokens: 0,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 0,
      searchQueries: 0,
      audioSeconds: 0,
      images: 40,
      providerCostMicroUsd: 2_680_000, // 40 * $0.067
      creditsCharged: 1_360,
      listValueMicroUsd: 2_720_000,
      realizedValueMicroUsd: 7_548_000,
    },
  },
  {
    kind: "SPEECH",
    model: "speech-natural",
    plan: "STANDARD",
    base: {
      calls: 110,
      failedCalls: 1,
      inputTokens: 140_000,
      outputTokens: 0,
      thoughtTokens: 0,
      audioInputTokens: 0,
      searches: 0,
      searchQueries: 0,
      audioSeconds: 2_400,
      images: 0,
      providerCostMicroUsd: 430_000, // 2400 * $0.00015 + 0.14M * $0.50
      creditsCharged: 280,
      listValueMicroUsd: 560_000,
      realizedValueMicroUsd: 1_554_000,
    },
  },
  {
    kind: "TRANSCRIPTION",
    model: "audio-transcribe",
    plan: "LITE",
    base: {
      calls: 65,
      failedCalls: 0,
      inputTokens: 320_000,
      outputTokens: 48_000,
      thoughtTokens: 0,
      audioInputTokens: 300_000,
      searches: 0,
      searchQueries: 0,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 227_000,
      creditsCharged: 150,
      listValueMicroUsd: 300_000,
      realizedValueMicroUsd: 935_625,
    },
  },
];

/** Deterministic day variation factor in `[0.85, 1.15]` so charts have realistic shape. */
function dayFactor(day: string): number {
  let hash = 0;
  for (let i = 0; i < day.length; i++) {
    hash = (hash * 31 + day.charCodeAt(i)) % 997;
  }
  return 0.85 + (hash % 31) / 100;
}

function scaleMetrics(
  base: Omit<KlecxCostMetrics, "marginMicroUsd">,
  factor: number
): KlecxCostMetrics {
  const providerCostMicroUsd = Math.round(base.providerCostMicroUsd * factor);
  const realizedValueMicroUsd = Math.round(base.realizedValueMicroUsd * factor);
  return {
    calls: Math.round(base.calls * factor),
    failedCalls: Math.round(base.failedCalls * factor),
    inputTokens: Math.round(base.inputTokens * factor),
    outputTokens: Math.round(base.outputTokens * factor),
    thoughtTokens: Math.round(base.thoughtTokens * factor),
    audioInputTokens: Math.round(base.audioInputTokens * factor),
    searches: Math.round(base.searches * factor),
    searchQueries: Math.round(base.searchQueries * factor),
    audioSeconds: Math.round(base.audioSeconds * factor * 100) / 100,
    images: Math.round(base.images * factor),
    providerCostMicroUsd,
    creditsCharged: Math.round(base.creditsCharged * factor),
    listValueMicroUsd: Math.round(base.listValueMicroUsd * factor),
    realizedValueMicroUsd,
    marginMicroUsd: realizedValueMicroUsd - providerCostMicroUsd,
  };
}

function dayRevenue(day: string): {
  gross: number;
  tax: number;
  refunds: number;
  payments: number;
  refundCount: number;
  disputeCount: number;
} {
  const f = dayFactor(day);
  const gross = Math.round(48_500_000 * f);
  const tax = Math.round(gross * 0.08);
  const refunds = Math.round(1_200_000 * f);
  return {
    gross,
    tax,
    refunds,
    payments: Math.max(1, Math.round(6 * f)),
    refundCount: f > 1.05 ? 1 : 0,
    disputeCount: 0,
  };
}

function summarizePeriod(dates: string[]) {
  const totals = emptyMetrics();
  let grossRevenueMicroUsd = 0;
  let taxMicroUsd = 0;
  let refundsMicroUsd = 0;
  let paymentCount = 0;
  let refundCount = 0;
  let disputeCount = 0;

  for (const day of dates) {
    const f = dayFactor(day);
    for (const slice of DAILY_SLICES) {
      addMetrics(totals, scaleMetrics(slice.base, f));
    }
    const rev = dayRevenue(day);
    grossRevenueMicroUsd += rev.gross;
    taxMicroUsd += rev.tax;
    refundsMicroUsd += rev.refunds;
    paymentCount += rev.payments;
    refundCount += rev.refundCount;
    disputeCount += rev.disputeCount;
  }

  const netRevenueBeforeFeesMicroUsd = grossRevenueMicroUsd - refundsMicroUsd;
  const listMarginMicroUsd = totals.listValueMicroUsd - totals.providerCostMicroUsd;

  return {
    from: dates[0]!,
    to: dates[dates.length - 1]!,
    days: dates.length,
    ...totals,
    marginPct:
      totals.realizedValueMicroUsd > 0
        ? roundRatio(totals.marginMicroUsd / totals.realizedValueMicroUsd)
        : null,
    listMarginMicroUsd,
    listMarginPct:
      totals.listValueMicroUsd > 0
        ? roundRatio(listMarginMicroUsd / totals.listValueMicroUsd)
        : null,
    grossRevenueMicroUsd,
    taxMicroUsd,
    refundsMicroUsd,
    netRevenueBeforeFeesMicroUsd,
    providerFeeMicroUsd: null,
    paymentCount,
    refundCount,
    disputeCount,
    breakageMicroUsd: netRevenueBeforeFeesMicroUsd - totals.realizedValueMicroUsd,
  };
}

export function buildFakeCostSummary(
  range: Extract<FakeRangeResult, { ok: true }>,
  now = new Date()
): KlecxCostSummary {
  const startMs = Date.parse(`${range.from}T00:00:00.000Z`);
  const prevDates: string[] = [];
  for (let i = range.days; i >= 1; i--) {
    prevDates.push(formatUtcDay(new Date(startMs - i * DAY_MS)));
  }

  const endDate = new Date(`${range.to}T00:00:00.000Z`);
  const monthStart = new Date(
    Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 1)
  );
  const mtdDates: string[] = [];
  for (let t = monthStart.getTime(); t <= endDate.getTime(); t += DAY_MS) {
    mtdDates.push(formatUtcDay(new Date(t)));
  }
  const mtd = summarizePeriod(mtdDates);
  const todayStr = formatUtcDay(now);
  const todaySummary = summarizePeriod([todayStr]);

  const freeRequestsPerMonth = 5_000;
  const dailyRequestCap = 1_500;

  return {
    range: { from: range.from, to: range.to, days: range.days },
    current: summarizePeriod(range.dates),
    previous: summarizePeriod(prevDates),
    searches: {
      month: formatUtcDay(monthStart).slice(0, 7),
      monthToDateRequests: mtd.searches,
      monthToDateQueries: mtd.searchQueries,
      freeRequestsPerMonth,
      freeRequestsRemaining: Math.max(0, freeRequestsPerMonth - mtd.searches),
      today: todayStr,
      todayRequests: todaySummary.searches,
      dailyRequestCap,
    },
  };
}

export function buildFakeCostTimeseries(
  range: Extract<FakeRangeResult, { ok: true }>,
  groupBy: KlecxCostGroupBy
): KlecxCostTimeseries {
  const days = range.dates.map((day) => {
    const f = dayFactor(day);
    const total = emptyMetrics();
    const groups: Record<string, KlecxCostMetrics> = {};
    for (const slice of DAILY_SLICES) {
      const m = scaleMetrics(slice.base, f);
      addMetrics(total, m);
      if (groupBy !== "none") {
        const key =
          groupBy === "kind"
            ? slice.kind
            : groupBy === "model"
              ? slice.model
              : slice.plan;
        if (!groups[key]) groups[key] = emptyMetrics();
        addMetrics(groups[key]!, m);
      }
    }
    const rev = dayRevenue(day);
    return {
      day,
      ...total,
      grossRevenueMicroUsd: rev.gross,
      refundsMicroUsd: rev.refunds,
      ...(groupBy !== "none" ? { groups } : {}),
    };
  });

  return {
    range: { from: range.from, to: range.to, days: range.days },
    groupBy,
    days,
  };
}

export function buildFakeCostBreakdown(
  range: Extract<FakeRangeResult, { ok: true }>,
  by: KlecxCostBreakdownBy
): KlecxCostBreakdown {
  const byKey = new Map<string, KlecxCostMetrics>();
  const totals = emptyMetrics();

  for (const day of range.dates) {
    const f = dayFactor(day);
    for (const slice of DAILY_SLICES) {
      const m = scaleMetrics(slice.base, f);
      addMetrics(totals, m);
      const key =
        by === "kind" ? slice.kind : by === "model" ? slice.model : slice.plan;
      let bucket = byKey.get(key);
      if (!bucket) {
        bucket = emptyMetrics();
        byKey.set(key, bucket);
      }
      addMetrics(bucket, m);
    }
  }

  const rows = [...byKey.entries()]
    .map(([key, m]) => {
      const listMargin = m.listValueMicroUsd - m.providerCostMicroUsd;
      return {
        key,
        ...m,
        avgCostPerCallMicroUsd:
          m.calls > 0 ? Math.round(m.providerCostMicroUsd / m.calls) : null,
        costPer1kOutputTokensMicroUsd:
          m.outputTokens > 0
            ? Math.round((m.providerCostMicroUsd * 1000) / m.outputTokens)
            : null,
        marginPct:
          m.realizedValueMicroUsd > 0
            ? roundRatio(m.marginMicroUsd / m.realizedValueMicroUsd)
            : null,
        listMarginPct:
          m.listValueMicroUsd > 0
            ? roundRatio(listMargin / m.listValueMicroUsd)
            : null,
        costSharePct:
          totals.providerCostMicroUsd > 0
            ? roundRatio(m.providerCostMicroUsd / totals.providerCostMicroUsd)
            : null,
      };
    })
    .sort((a, b) => b.providerCostMicroUsd - a.providerCostMicroUsd);

  const totalListMargin = totals.listValueMicroUsd - totals.providerCostMicroUsd;

  return {
    range: { from: range.from, to: range.to, days: range.days },
    by,
    totals: {
      ...totals,
      marginPct:
        totals.realizedValueMicroUsd > 0
          ? roundRatio(totals.marginMicroUsd / totals.realizedValueMicroUsd)
          : null,
      listMarginPct:
        totals.listValueMicroUsd > 0
          ? roundRatio(totalListMargin / totals.listValueMicroUsd)
          : null,
    },
    rows,
  };
}

export function buildFakeUnitEconomics(
  range: Extract<FakeRangeResult, { ok: true }>
): KlecxCostUnitEconomics {
  const scale = range.days / 30;
  const rows = [
    {
      plan: "FREE",
      interval: null,
      planPriceMonthlyMicroUsd: 0,
      planCreditsPerMonth: 100,
      payingAccounts: 0,
      activeAccounts: 240,
      grossRevenueMicroUsd: 0,
      refundsMicroUsd: 0,
      netRevenueBeforeFeesMicroUsd: 0,
      paymentCount: 0,
      revenuePerAccountMicroUsd: null,
      totalProviderCostMicroUsd: Math.round(32_400_000 * scale),
      totalRealizedValueMicroUsd: 0,
      totalCreditsCharged: Math.round(21_600 * scale),
      providerCostMeanMicroUsd: Math.round(135_000 * scale),
      providerCostMedianMicroUsd: Math.round(92_000 * scale),
      providerCostP95MicroUsd: Math.round(410_000 * scale),
      marginPerAccountMicroUsd: null,
      realizedMarginPerAccountMicroUsd: -Math.round(135_000 * scale),
      accountsOverPaymentCount: 240,
    },
    {
      plan: "LITE",
      interval: "month",
      planPriceMonthlyMicroUsd: 4_990_000,
      planCreditsPerMonth: 800,
      payingAccounts: 95,
      activeAccounts: 82,
      grossRevenueMicroUsd: Math.round(474_050_000 * scale),
      refundsMicroUsd: Math.round(9_980_000 * scale),
      netRevenueBeforeFeesMicroUsd: Math.round(464_070_000 * scale),
      paymentCount: Math.max(1, Math.round(95 * scale)),
      revenuePerAccountMicroUsd: Math.round((464_070_000 * scale) / 95),
      totalProviderCostMicroUsd: Math.round(128_400_000 * scale),
      totalRealizedValueMicroUsd: Math.round(248_900_000 * scale),
      totalCreditsCharged: Math.round(39_900 * scale),
      providerCostMeanMicroUsd: Math.round((128_400_000 * scale) / 82),
      providerCostMedianMicroUsd: Math.round(1_240_000 * scale),
      providerCostP95MicroUsd: Math.round(4_150_000 * scale),
      marginPerAccountMicroUsd:
        Math.round((464_070_000 * scale) / 95) -
        Math.round((128_400_000 * scale) / 82),
      realizedMarginPerAccountMicroUsd: Math.round(
        ((248_900_000 - 128_400_000) * scale) / 82
      ),
      accountsOverPaymentCount: 3,
    },
    {
      plan: "LITE",
      interval: "year",
      planPriceMonthlyMicroUsd: 4_083_333,
      planCreditsPerMonth: 800,
      payingAccounts: 24,
      activeAccounts: 20,
      grossRevenueMicroUsd: Math.round(98_000_000 * scale),
      refundsMicroUsd: 0,
      netRevenueBeforeFeesMicroUsd: Math.round(98_000_000 * scale),
      paymentCount: Math.max(1, Math.round(2 * scale)),
      revenuePerAccountMicroUsd: Math.round((98_000_000 * scale) / 24),
      totalProviderCostMicroUsd: Math.round(27_600_000 * scale),
      totalRealizedValueMicroUsd: Math.round(52_000_000 * scale),
      totalCreditsCharged: Math.round(12_730 * scale),
      providerCostMeanMicroUsd: Math.round((27_600_000 * scale) / 20),
      providerCostMedianMicroUsd: Math.round(1_120_000 * scale),
      providerCostP95MicroUsd: Math.round(3_400_000 * scale),
      marginPerAccountMicroUsd:
        Math.round((98_000_000 * scale) / 24) -
        Math.round((27_600_000 * scale) / 20),
      realizedMarginPerAccountMicroUsd: Math.round(
        ((52_000_000 - 27_600_000) * scale) / 20
      ),
      accountsOverPaymentCount: 1,
    },
    {
      plan: "STANDARD",
      interval: "month",
      planPriceMonthlyMicroUsd: 9_990_000,
      planCreditsPerMonth: 1_800,
      payingAccounts: 68,
      activeAccounts: 61,
      grossRevenueMicroUsd: Math.round(679_320_000 * scale),
      refundsMicroUsd: Math.round(19_980_000 * scale),
      netRevenueBeforeFeesMicroUsd: Math.round(659_340_000 * scale),
      paymentCount: Math.max(1, Math.round(68 * scale)),
      revenuePerAccountMicroUsd: Math.round((659_340_000 * scale) / 68),
      totalProviderCostMicroUsd: Math.round(215_200_000 * scale),
      totalRealizedValueMicroUsd: Math.round(448_000_000 * scale),
      totalCreditsCharged: Math.round(80_720 * scale),
      providerCostMeanMicroUsd: Math.round((215_200_000 * scale) / 61),
      providerCostMedianMicroUsd: Math.round(2_850_000 * scale),
      providerCostP95MicroUsd: Math.round(8_900_000 * scale),
      marginPerAccountMicroUsd:
        Math.round((659_340_000 * scale) / 68) -
        Math.round((215_200_000 * scale) / 61),
      realizedMarginPerAccountMicroUsd: Math.round(
        ((448_000_000 - 215_200_000) * scale) / 61
      ),
      accountsOverPaymentCount: 2,
    },
    {
      plan: "STANDARD",
      interval: "year",
      planPriceMonthlyMicroUsd: 8_250_000,
      planCreditsPerMonth: 1_800,
      payingAccounts: 18,
      activeAccounts: 16,
      grossRevenueMicroUsd: Math.round(148_500_000 * scale),
      refundsMicroUsd: 0,
      netRevenueBeforeFeesMicroUsd: Math.round(148_500_000 * scale),
      paymentCount: Math.max(1, Math.round(2 * scale)),
      revenuePerAccountMicroUsd: Math.round((148_500_000 * scale) / 18),
      totalProviderCostMicroUsd: Math.round(48_400_000 * scale),
      totalRealizedValueMicroUsd: Math.round(97_350_000 * scale),
      totalCreditsCharged: Math.round(21_240 * scale),
      providerCostMeanMicroUsd: Math.round((48_400_000 * scale) / 16),
      providerCostMedianMicroUsd: Math.round(2_600_000 * scale),
      providerCostP95MicroUsd: Math.round(7_400_000 * scale),
      marginPerAccountMicroUsd:
        Math.round((148_500_000 * scale) / 18) -
        Math.round((48_400_000 * scale) / 16),
      realizedMarginPerAccountMicroUsd: Math.round(
        ((97_350_000 - 48_400_000) * scale) / 16
      ),
      accountsOverPaymentCount: 1,
    },
    {
      plan: "PRO",
      interval: "month",
      planPriceMonthlyMicroUsd: 16_990_000,
      planCreditsPerMonth: 3_500,
      payingAccounts: 22,
      activeAccounts: 21,
      grossRevenueMicroUsd: Math.round(373_780_000 * scale),
      refundsMicroUsd: 0,
      netRevenueBeforeFeesMicroUsd: Math.round(373_780_000 * scale),
      paymentCount: Math.max(1, Math.round(22 * scale)),
      revenuePerAccountMicroUsd: Math.round((373_780_000 * scale) / 22),
      totalProviderCostMicroUsd: Math.round(118_500_000 * scale),
      totalRealizedValueMicroUsd: Math.round(238_800_000 * scale),
      totalCreditsCharged: Math.round(49_200 * scale),
      providerCostMeanMicroUsd: Math.round((118_500_000 * scale) / 21),
      providerCostMedianMicroUsd: Math.round(4_900_000 * scale),
      providerCostP95MicroUsd: Math.round(14_200_000 * scale),
      marginPerAccountMicroUsd:
        Math.round((373_780_000 * scale) / 22) -
        Math.round((118_500_000 * scale) / 21),
      realizedMarginPerAccountMicroUsd: Math.round(
        ((238_800_000 - 118_500_000) * scale) / 21
      ),
      accountsOverPaymentCount: 1,
    },
    {
      plan: "PRO",
      interval: "year",
      planPriceMonthlyMicroUsd: 14_083_333,
      planCreditsPerMonth: 3_500,
      payingAccounts: 7,
      activeAccounts: 7,
      grossRevenueMicroUsd: Math.round(98_583_331 * scale),
      refundsMicroUsd: 0,
      netRevenueBeforeFeesMicroUsd: Math.round(98_583_331 * scale),
      paymentCount: 1,
      revenuePerAccountMicroUsd: Math.round((98_583_331 * scale) / 7),
      totalProviderCostMicroUsd: Math.round(32_200_000 * scale),
      totalRealizedValueMicroUsd: Math.round(69_500_000 * scale),
      totalCreditsCharged: Math.round(17_270 * scale),
      providerCostMeanMicroUsd: Math.round((32_200_000 * scale) / 7),
      providerCostMedianMicroUsd: Math.round(4_100_000 * scale),
      providerCostP95MicroUsd: Math.round(11_800_000 * scale),
      marginPerAccountMicroUsd:
        Math.round((98_583_331 * scale) / 7) -
        Math.round((32_200_000 * scale) / 7),
      realizedMarginPerAccountMicroUsd: Math.round(
        ((69_500_000 - 32_200_000) * scale) / 7
      ),
      accountsOverPaymentCount: 0,
    },
  ];

  return {
    range: { from: range.from, to: range.to, days: range.days },
    rows,
  };
}

const FAKE_TOP_ACCOUNTS = [
  {
    billedAccountId: "acct_01",
    userId: "user_01",
    email: "heavy.pro@example.com",
    plan: "PRO",
    interval: "month",
    calls: 1_840,
    providerCostMicroUsd: 19_450_000,
    creditsCharged: 3_420,
    listValueMicroUsd: 6_840_000,
    realizedValueMicroUsd: 16_601_657,
  },
  {
    billedAccountId: "acct_02",
    userId: "user_02",
    email: "studio.lead@example.com",
    plan: "STANDARD",
    interval: "month",
    calls: 1_210,
    providerCostMicroUsd: 11_820_000,
    creditsCharged: 1_780,
    listValueMicroUsd: 3_560_000,
    realizedValueMicroUsd: 9_879_000,
  },
  {
    billedAccountId: "acct_03",
    userId: "user_03",
    email: "researcher@example.com",
    plan: "PRO",
    interval: "year",
    calls: 940,
    providerCostMicroUsd: 8_910_000,
    creditsCharged: 2_890,
    listValueMicroUsd: 5_780_000,
    realizedValueMicroUsd: 11_628_809,
  },
  {
    billedAccountId: "acct_04",
    userId: "user_04",
    email: "lite.power@example.com",
    plan: "LITE",
    interval: "month",
    calls: 780,
    providerCostMicroUsd: 5_640_000,
    creditsCharged: 790,
    listValueMicroUsd: 1_580_000,
    realizedValueMicroUsd: 4_927_625,
  },
  {
    billedAccountId: "acct_05",
    userId: "user_05",
    email: "free.explorer@example.com",
    plan: "FREE",
    interval: null,
    calls: 310,
    providerCostMicroUsd: 1_420_000,
    creditsCharged: 98,
    listValueMicroUsd: 196_000,
    realizedValueMicroUsd: 0,
  },
  {
    billedAccountId: "acct_deleted_06",
    userId: null,
    email: null,
    plan: "LITE",
    interval: "month",
    calls: 220,
    providerCostMicroUsd: 980_000,
    creditsCharged: 340,
    listValueMicroUsd: 680_000,
    realizedValueMicroUsd: 2_120_750,
  },
] as const;

export function buildFakeTopAccounts(
  range: Extract<FakeRangeResult, { ok: true }>,
  limit: number,
  hasPii: boolean
): KlecxTopAccounts {
  const clampedLimit = Math.max(1, Math.min(200, Math.round(limit)));
  const scale = range.days / 30;
  const accounts = FAKE_TOP_ACCOUNTS.slice(0, clampedLimit).map((a) => {
    const providerCostMicroUsd = Math.round(a.providerCostMicroUsd * scale);
    const realizedValueMicroUsd = Math.round(a.realizedValueMicroUsd * scale);
    return {
      billedAccountId: a.billedAccountId,
      userId: a.userId,
      email: hasPii ? a.email : null,
      plan: a.plan,
      interval: a.interval,
      calls: Math.max(1, Math.round(a.calls * scale)),
      providerCostMicroUsd,
      creditsCharged: Math.round(a.creditsCharged * scale),
      listValueMicroUsd: Math.round(a.listValueMicroUsd * scale),
      realizedValueMicroUsd,
      marginMicroUsd: realizedValueMicroUsd - providerCostMicroUsd,
    };
  });

  return {
    range: { from: range.from, to: range.to, days: range.days },
    limit: clampedLimit,
    hasPii,
    accounts,
  };
}

export function buildFakeUserCosts(
  userId: string,
  range: Extract<FakeRangeResult, { ok: true }>
): KlecxUserCosts {
  const perDayPaid = {
    calls: 18,
    failedCalls: 0,
    providerCostMicroUsd: 165_000,
    creditsCharged: 42,
    listValueMicroUsd: 84_000,
    realizedValueMicroUsd: 233_100,
    marginMicroUsd: 68_100,
  };
  const perDayOther = {
    calls: 3,
    failedCalls: 0,
    providerCostMicroUsd: 28_000,
    creditsCharged: 8,
    listValueMicroUsd: 16_000,
    realizedValueMicroUsd: 44_400,
    marginMicroUsd: 16_400,
  };
  const mul = (
    base: typeof perDayPaid,
    n: number
  ): typeof perDayPaid => ({
    calls: base.calls * n,
    failedCalls: base.failedCalls * n,
    providerCostMicroUsd: base.providerCostMicroUsd * n,
    creditsCharged: base.creditsCharged * n,
    listValueMicroUsd: base.listValueMicroUsd * n,
    realizedValueMicroUsd: base.realizedValueMicroUsd * n,
    marginMicroUsd: base.marginMicroUsd * n,
  });

  const paidByUser = mul(perDayPaid, range.days);
  const inOtherWorkspaces = mul(perDayOther, range.days);

  return {
    userId,
    billedAccountId: `acct_${userId}`,
    plan: "STANDARD",
    range: { from: range.from, to: range.to, days: range.days },
    paidByUser,
    inOtherWorkspaces,
    daily: range.dates.map((day) => ({
      day,
      paidByUser: { ...perDayPaid },
      inOtherWorkspaces: { ...perDayOther },
    })),
    byKind: [{ kind: "TEXT", paidByUser, inOtherWorkspaces }],
    byModel: [{ modelKey: "text-standard", paidByUser, inOtherWorkspaces }],
  };
}

export function buildFakeUsageSnapshot(
  range: Extract<FakeRangeResult, { ok: true }>
): KlecxUsageSnapshot {
  const days = range.dates.map((day, idx) => {
    const attachmentBytes = 12_500_000_000 + idx * 180_000_000;
    const speechCacheBytes = 1_850_000_000 + idx * 25_000_000;
    const exportBytes = 420_000_000;
    const supportScreenshotBytes = 115_000_000;
    const liteMonth = 95;
    const liteYear = 24;
    const standardMonth = 68;
    const standardYear = 18;
    const proMonth = 22;
    const proYear = 7;

    return {
      day,
      captured: true,
      storage: {
        attachmentBytes,
        attachmentCount: 4_820 + idx * 40,
        speechCacheBytes,
        speechCacheEntries: 3_120 + idx * 35,
        speechCacheSeconds: 92_400 + idx * 1_200,
        exportBytes,
        supportScreenshotBytes,
        totalBytes:
          attachmentBytes +
          speechCacheBytes +
          exportBytes +
          supportScreenshotBytes,
      },
      emails: {
        total: 185,
        notification: 112,
        authAndTransactional: 73,
      },
      accounts: {
        active: 447,
        payingTotal:
          liteMonth +
          liteYear +
          standardMonth +
          standardYear +
          proMonth +
          proYear,
        payingByPlan: {
          LITE: liteMonth + liteYear,
          STANDARD: standardMonth + standardYear,
          PRO: proMonth + proYear,
        },
        payingByPlanInterval: {
          LITE: { month: liteMonth, year: liteYear },
          STANDARD: { month: standardMonth, year: standardYear },
          PRO: { month: proMonth, year: proYear },
        },
      },
    };
  });

  return {
    range: { from: range.from, to: range.to, days: range.days },
    latest: days.length > 0 ? days[days.length - 1]! : null,
    days,
  };
}
