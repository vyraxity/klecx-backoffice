import {
  computeProviderCostMultiplier,
  computeWhatIfProjection,
  CURRENT_PROVIDER_PRICES,
  estimateModelCostMicroUsd,
  initialPlanOverrides,
  JAN_2027_PROVIDER_PRICES,
  planSlotKey,
} from "@/lib/costs/what-if";
import {
  computeDeltaPct,
  formatAudioSeconds,
  formatPercent,
  parseCostRangeParams,
} from "@/lib/costs/ranges";
import { formatMicroUsd } from "@/lib/format/money";
import { buildCsv, csvCell } from "@/lib/format/csv";
import { sortBreakdownRows } from "@/lib/costs/explorer";
import type {
  KlecxCostBreakdownRow,
  KlecxUnitEconomicsRow,
} from "@/lib/schemas/klecx/costs";

/**
 * Guide Step 3.3 tests: micro-USD formatting from Klecx integer numbers,
 * UTC range parsing, CSV formula safety, and browser What-if math against
 * hand-calculated fixtures.
 */

const UNIT_FIXTURE: KlecxUnitEconomicsRow[] = [
  {
    plan: "FREE",
    interval: null,
    planPriceMonthlyMicroUsd: 0,
    planCreditsPerMonth: 100,
    payingAccounts: 0,
    activeAccounts: 50,
    grossRevenueMicroUsd: 0,
    refundsMicroUsd: 0,
    netRevenueBeforeFeesMicroUsd: 0,
    paymentCount: 0,
    revenuePerAccountMicroUsd: null,
    totalProviderCostMicroUsd: 10_000_000, // $10.00
    totalRealizedValueMicroUsd: 0,
    totalCreditsCharged: 4_000,
    providerCostMeanMicroUsd: 200_000,
    providerCostMedianMicroUsd: 150_000,
    providerCostP95MicroUsd: 500_000,
    marginPerAccountMicroUsd: null,
    realizedMarginPerAccountMicroUsd: -200_000,
    accountsOverPaymentCount: 50,
  },
  {
    plan: "LITE",
    interval: "month",
    planPriceMonthlyMicroUsd: 5_000_000, // $5.00
    planCreditsPerMonth: 1_000, // $0.005/credit = 5,000 micro-USD/credit
    payingAccounts: 100, // $500.00 MRR
    activeAccounts: 80,
    grossRevenueMicroUsd: 500_000_000,
    refundsMicroUsd: 0,
    netRevenueBeforeFeesMicroUsd: 500_000_000,
    paymentCount: 100,
    revenuePerAccountMicroUsd: 5_000_000,
    totalProviderCostMicroUsd: 100_000_000, // $100.00
    totalRealizedValueMicroUsd: 250_000_000, // 50,000 paid credits × $0.005
    totalCreditsCharged: 55_000, // includes 5,000 admin-granted top-up credits ($0)
    providerCostMeanMicroUsd: 1_250_000,
    providerCostMedianMicroUsd: 1_000_000,
    providerCostP95MicroUsd: 3_000_000,
    marginPerAccountMicroUsd: 3_750_000,
    realizedMarginPerAccountMicroUsd: 1_875_000,
    accountsOverPaymentCount: 2,
  },
  {
    plan: "STANDARD",
    interval: "month",
    planPriceMonthlyMicroUsd: 10_000_000, // $10.00
    planCreditsPerMonth: 2_000, // $0.005/credit
    payingAccounts: 50, // $500.00 MRR
    activeAccounts: 45,
    grossRevenueMicroUsd: 500_000_000,
    refundsMicroUsd: 0,
    netRevenueBeforeFeesMicroUsd: 500_000_000,
    paymentCount: 50,
    revenuePerAccountMicroUsd: 10_000_000,
    totalProviderCostMicroUsd: 150_000_000, // $150.00
    totalRealizedValueMicroUsd: 300_000_000, // $300.00
    totalCreditsCharged: 60_000,
    providerCostMeanMicroUsd: 3_333_333,
    providerCostMedianMicroUsd: 2_900_000,
    providerCostP95MicroUsd: 7_500_000,
    marginPerAccountMicroUsd: 6_666_667,
    realizedMarginPerAccountMicroUsd: 3_333_333,
    accountsOverPaymentCount: 1,
  },
];

const MODEL_FIXTURE: KlecxCostBreakdownRow[] = [
  {
    key: "text-standard",
    calls: 1_000,
    failedCalls: 0,
    inputTokens: 40_000_000, // 40M × $0.75 = $30.00
    outputTokens: 16_000_000, // (16M + 4M) × $3.75 = $75.00
    thoughtTokens: 4_000_000,
    audioInputTokens: 0,
    searches: 500,
    searchQueries: 1_000, // 1,000 × $0.014 = $14.00
    audioSeconds: 0,
    images: 0,
    providerCostMicroUsd: 119_000_000, // $119.00
    creditsCharged: 50_000,
    listValueMicroUsd: 100_000_000,
    realizedValueMicroUsd: 250_000_000,
    marginMicroUsd: 131_000_000,
    avgCostPerCallMicroUsd: 119_000,
    costPer1kOutputTokensMicroUsd: 7_438,
    marginPct: 0.524,
    listMarginPct: -0.19,
    costSharePct: 0.65,
  },
  {
    key: "text-economy",
    calls: 2_000,
    failedCalls: 0,
    inputTokens: 20_000_000, // 16M text × $0.25 ($4) + 4M audio × $0.50 ($2) = $6
    outputTokens: 10_000_000, // 10M × $1.50 = $15
    thoughtTokens: 0,
    audioInputTokens: 4_000_000,
    searches: 0,
    searchQueries: 0,
    audioSeconds: 0,
    images: 0,
    providerCostMicroUsd: 21_000_000, // $21.00
    creditsCharged: 10_000,
    listValueMicroUsd: 20_000_000,
    realizedValueMicroUsd: 50_000_000,
    marginMicroUsd: 29_000_000,
    avgCostPerCallMicroUsd: 10_500,
    costPer1kOutputTokensMicroUsd: 2_100,
    marginPct: 0.58,
    listMarginPct: -0.05,
    costSharePct: 0.11,
  },
  {
    key: "image-standard",
    calls: 500,
    failedCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    audioInputTokens: 0,
    searches: 0,
    searchQueries: 0,
    audioSeconds: 0,
    images: 500, // 500 × $0.067 = $33.50
    providerCostMicroUsd: 33_500_000,
    creditsCharged: 17_000,
    listValueMicroUsd: 34_000_000,
    realizedValueMicroUsd: 85_000_000,
    marginMicroUsd: 51_500_000,
    avgCostPerCallMicroUsd: 67_000,
    costPer1kOutputTokensMicroUsd: null,
    marginPct: 0.6059,
    listMarginPct: 0.0147,
    costSharePct: 0.18,
  },
  {
    key: "speech-natural",
    calls: 300,
    failedCalls: 0,
    inputTokens: 2_000_000, // 2M × $0.50 = $1.00
    outputTokens: 0,
    thoughtTokens: 0,
    audioInputTokens: 0,
    searches: 0,
    searchQueries: 0,
    audioSeconds: 60_000, // 60,000 × $0.00015 = $9.00
    images: 0,
    providerCostMicroUsd: 10_000_000, // $10.00
    creditsCharged: 5_000,
    listValueMicroUsd: 10_000_000,
    realizedValueMicroUsd: 25_000_000,
    marginMicroUsd: 15_000_000,
    avgCostPerCallMicroUsd: 33_333,
    costPer1kOutputTokensMicroUsd: null,
    marginPct: 0.6,
    listMarginPct: 0,
    costSharePct: 0.06,
  },
];

describe("What-if provider cost estimation (A5 §1)", () => {
  it("matches exact per-model formulas under current provider prices", () => {
    expect(
      estimateModelCostMicroUsd(MODEL_FIXTURE[0]!, CURRENT_PROVIDER_PRICES)
    ).toBe(119_000_000);
    expect(
      estimateModelCostMicroUsd(MODEL_FIXTURE[1]!, CURRENT_PROVIDER_PRICES)
    ).toBe(21_000_000);
    expect(
      estimateModelCostMicroUsd(MODEL_FIXTURE[2]!, CURRENT_PROVIDER_PRICES)
    ).toBe(33_500_000);
    expect(
      estimateModelCostMicroUsd(MODEL_FIXTURE[3]!, CURRENT_PROVIDER_PRICES)
    ).toBe(10_000_000);
  });

  it("computes the exact Jan 2027 step-up multiplier", () => {
    // Baseline total: 119 + 21 + 33.5 + 10 = $183.50
    // Jan 2027:
    //   text-standard tokens double: ($30 + $75) × 2 + $14 search = $224.00
    //   text-economy unchanged: $21.00
    //   image-standard unchanged: $33.50
    //   speech-natural doubles: ($1 + $9) × 2 = $20.00
    // Projected total = $298.50 → multiplier = 298.5 / 183.5
    const res = computeProviderCostMultiplier(
      MODEL_FIXTURE,
      JAN_2027_PROVIDER_PRICES
    );
    expect(res.baselineModelCostMicroUsd).toBe(183_500_000);
    expect(res.projectedModelCostMicroUsd).toBe(298_500_000);
    expect(res.multiplier).toBeCloseTo(298.5 / 183.5, 6);
  });
});

describe("What-if monthly margin projection against fixtures", () => {
  it("returns zero deltas when overrides match current prices and credits", () => {
    const plans = initialPlanOverrides(UNIT_FIXTURE);
    const res = computeWhatIfProjection(UNIT_FIXTURE, MODEL_FIXTURE, 30, {
      plans,
      providerPrices: CURRENT_PROVIDER_PRICES,
    });

    expect(res.providerCostMultiplier).toBe(1);
    // MRR: Lite $500 + Standard $500 = $1,000
    expect(res.totals.baselineMonthlyRevenueMicroUsd).toBe(1_000_000_000);
    expect(res.totals.projectedMonthlyRevenueMicroUsd).toBe(1_000_000_000);
    // Provider cost: Free $10 + Lite $100 + Standard $150 = $260
    expect(res.totals.baselineMonthlyProviderCostMicroUsd).toBe(260_000_000);
    expect(res.totals.projectedMonthlyProviderCostMicroUsd).toBe(260_000_000);
    // Subscription margin: $1,000 - $260 = $740 (74.0%)
    expect(res.totals.projectedMonthlySubMarginMicroUsd).toBe(740_000_000);
    expect(res.totals.projectedSubMarginPct).toBe(0.74);
    // Realized value: $250 + $300 = $550; Call margin: $550 - $260 = $290
    expect(res.totals.projectedMonthlyRealizedValueMicroUsd).toBe(550_000_000);
    expect(res.totals.projectedMonthlyCallMarginMicroUsd).toBe(290_000_000);
    expect(res.totals.subMarginDeltaMicroUsd).toBe(0);
    expect(res.totals.callMarginDeltaMicroUsd).toBe(0);
  });

  it("recomputes MRR, $/credit, realized value (preserving $0 top-ups), and breakage when changing plan price and credits", () => {
    const plans = initialPlanOverrides(UNIT_FIXTURE);
    // Raise Lite price $5 → $6 (+20%), keep credits at 1,000 → $/credit goes $0.005 → $0.006 (+20%)
    plans[planSlotKey("LITE", "month")] = {
      monthlyPriceUsd: 6,
      monthlyCredits: 1_000,
    };
    // Double Standard credits 2,000 → 4,000 at same $10 → $/credit halves ($0.005 → $0.0025)
    plans[planSlotKey("STANDARD", "month")] = {
      monthlyPriceUsd: 10,
      monthlyCredits: 4_000,
    };

    const res = computeWhatIfProjection(UNIT_FIXTURE, MODEL_FIXTURE, 30, {
      plans,
      providerPrices: CURRENT_PROVIDER_PRICES,
    });

    const lite = res.rows.find((r) => r.slotKey === "LITE|month")!;
    // Lite MRR: 100 × $6 = $600 (+$100)
    expect(lite.projectedMonthlyRevenueMicroUsd).toBe(600_000_000);
    expect(lite.projectedValuePerCreditMicroUsd).toBe(6_000);
    // Lite realized value scales by 6000/5000 = 1.2× on the $250 paid credits → $300
    // (top-up grants remain $0!)
    expect(lite.projectedMonthlyRealizedValueMicroUsd).toBe(300_000_000);
    expect(lite.subMarginDeltaMicroUsd).toBe(100_000_000);
    expect(lite.callMarginDeltaMicroUsd).toBe(50_000_000);
    expect(lite.projectedMonthlyBreakageMicroUsd).toBe(300_000_000);

    const std = res.rows.find((r) => r.slotKey === "STANDARD|month")!;
    // Standard MRR unchanged ($500), $/credit halves to $0.0025, realized halves $300 → $150
    expect(std.projectedMonthlyRevenueMicroUsd).toBe(500_000_000);
    expect(std.projectedValuePerCreditMicroUsd).toBe(2_500);
    expect(std.projectedMonthlyRealizedValueMicroUsd).toBe(150_000_000);
    expect(std.projectedMonthlyCallMarginMicroUsd).toBe(0); // $150 - $150
    expect(std.projectedMonthlyBreakageMicroUsd).toBe(350_000_000);
  });

  it("scales provider costs when provider prices change and normalizes non-30-day ranges", () => {
    const plans = initialPlanOverrides(UNIT_FIXTURE);
    // 15-day window normalizes usage & costs by 2× to a 30-day month.
    const res = computeWhatIfProjection(UNIT_FIXTURE, MODEL_FIXTURE, 15, {
      plans,
      providerPrices: JAN_2027_PROVIDER_PRICES,
    });

    // Baseline monthly cost = $260 × (30 / 15) = $520
    expect(res.totals.baselineMonthlyProviderCostMicroUsd).toBe(520_000_000);
    const expectedMult = 298.5 / 183.5;
    expect(res.totals.projectedMonthlyProviderCostMicroUsd).toBeCloseTo(
      520_000_000 * expectedMult,
      -2
    );
    // Free plan always remains $0 price and $0 realized value.
    const free = res.rows.find((r) => r.plan === "FREE")!;
    expect(free.projectedMonthlyPriceMicroUsd).toBe(0);
    expect(free.projectedMonthlyRealizedValueMicroUsd).toBe(0);
  });
});

describe("micro-USD formatting, UTC ranges, sorting, and CSV safety", () => {
  it("formats Klecx integer micro-USD numbers via BigInt accurately", () => {
    expect(formatMicroUsd(BigInt(4_308_000))).toBe("$4.31");
    expect(formatMicroUsd(BigInt(4_308_000), { precision: "exact" })).toBe(
      "$4.308"
    );
    expect(formatMicroUsd(BigInt(5_550), { precision: "auto" })).toBe(
      "$0.00555"
    );
    expect(formatMicroUsd(BigInt(-1_420_000), { signed: true })).toBe("-$1.42");
    expect(formatMicroUsd(BigInt(12_345_678_900_000))).toBe("$12,345,678.90");
  });

  it("resolves UTC range presets and rejects invalid or >366d custom ranges", () => {
    const now = new Date("2026-12-11T15:00:00Z");
    expect(parseCostRangeParams({ preset: "7d" }, now)).toEqual({
      preset: "7d",
      from: "2026-12-05",
      to: "2026-12-11",
      days: 7,
    });
    expect(parseCostRangeParams({ preset: "month" }, now)).toEqual({
      preset: "month",
      from: "2026-12-01",
      to: "2026-12-11",
      days: 11,
    });
    expect(parseCostRangeParams({ preset: "last_month" }, now)).toEqual({
      preset: "last_month",
      from: "2026-11-01",
      to: "2026-11-30",
      days: 30,
    });
    expect(
      parseCostRangeParams({ from: "2026-11-10", to: "2026-11-20" }, now)
    ).toEqual({
      preset: "custom",
      from: "2026-11-10",
      to: "2026-11-20",
      days: 11,
    });
    // Inverted or >366 days falls back safely to 30d.
    expect(
      parseCostRangeParams({ from: "2026-12-11", to: "2026-12-01" }, now).preset
    ).toBe("30d");
    expect(
      parseCostRangeParams({ from: "2025-01-01", to: "2026-12-11" }, now).preset
    ).toBe("30d");
  });

  it("computes deltas, percentages, audio durations, breakdown sorting, and formula-safe CSV", () => {
    expect(computeDeltaPct(120, 100)).toBeCloseTo(0.2);
    expect(computeDeltaPct(100, 0)).toBeNull();
    expect(computeDeltaPct(0, 0)).toBe(0);
    expect(formatPercent(0.524, { signed: true })).toBe("+52.4%");
    expect(formatAudioSeconds(45)).toBe("45.0s");
    expect(formatAudioSeconds(125)).toBe("2m 5s");
    expect(formatAudioSeconds(3660)).toBe("1h 1m");

    const ascByCalls = sortBreakdownRows(MODEL_FIXTURE, "calls", "asc");
    expect(ascByCalls.map((r) => r.key)).toEqual([
      "speech-natural",
      "image-standard",
      "text-standard",
      "text-economy",
    ]);

    expect(csvCell("=SUM(A1:A2)")).toBe(`"'=SUM(A1:A2)"`);
    expect(csvCell("+1+1")).toBe(`"'+1+1"`);
    expect(csvCell('a"b')).toBe(`"a""b"`);
    expect(buildCsv(["col"], [["=cmd"]])).toBe(`"col"\n"'=cmd"\n`);
  });
});

describe("estimateModelCostMicroUsd matches Klecx's generationCostUsd", () => {
  it("prices Standard's audio input tokens at Standard's input price", () => {
    const row = {
      key: "text-standard",
      inputTokens: 1_000_000,
      audioInputTokens: 400_000,
      outputTokens: 100_000,
      thoughtTokens: 100_000,
      searchQueries: 10,
      audioSeconds: 0,
      images: 0,
      providerCostMicroUsd: 0,
    };
    // 600k text × $0.75 + 400k audio × $0.75 (no audio price of its own)
    // + 200k output/thought × $3.75 + 10 queries × $0.014
    // = $0.45 + $0.30 + $0.75 + $0.14 = $1.64
    expect(estimateModelCostMicroUsd(row, CURRENT_PROVIDER_PRICES)).toBe(
      1_640_000
    );
    // From 2027-01-01: $1.50 in, $7.50 out → $0.90 + $0.60 + $1.50 + $0.14
    expect(estimateModelCostMicroUsd(row, JAN_2027_PROVIDER_PRICES)).toBe(
      3_140_000
    );
  });
});
