import type {
  KlecxCostBreakdownRow,
  KlecxUnitEconomicsRow,
} from "@/lib/schemas/klecx/costs";

/**
 * Pure browser-only What-if calculator for Costs → Plans (guide Step 3.3).
 *
 * Computes projected monthly margins at the last 30 days' usage volume when
 * changing:
 *  - a plan's monthly price (USD) or monthly credit allowance, and/or
 *  - provider unit prices (per 1M tokens, per image, per search query, per
 *    audio second) or an overall provider cost multiplier.
 *
 * Nothing is saved. All monetary outputs are integer micro-USD (1 USD = 1,000,000).
 */

export const MICRO_USD_PER_USD = 1_000_000;

export type ProviderPriceConfig = {
  /** USD per 1M input tokens (text-economy). */
  economyInPerM: number;
  /** USD per 1M output/thought tokens (text-economy). */
  economyOutPerM: number;
  /** USD per 1M audio input tokens (text-economy & audio-transcribe). */
  economyAudioInPerM: number;
  /** USD per 1M input tokens (text-standard). */
  standardInPerM: number;
  /** USD per 1M output/thought tokens (text-standard). */
  standardOutPerM: number;
  /** USD per generated image (image-standard). */
  perImageUsd: number;
  /** USD per audio second (speech-natural). */
  speechPerSecondUsd: number;
  /** USD per 1M TTS text input tokens (speech-natural). */
  speechTextInPerM: number;
  /** USD per executed search query (grounding). */
  perSearchQueryUsd: number;
};

/** Current provider price book (matches Klecx `lib/ai/provider-prices.ts` through 2026-12-31). */
export const CURRENT_PROVIDER_PRICES: ProviderPriceConfig = {
  economyInPerM: 0.25,
  economyOutPerM: 1.5,
  economyAudioInPerM: 0.5,
  standardInPerM: 0.75,
  standardOutPerM: 3.75,
  perImageUsd: 0.067,
  speechPerSecondUsd: 0.00015,
  speechTextInPerM: 0.5,
  perSearchQueryUsd: 0.014,
};

/** Scheduled 2027-01-01 provider price book (Standard Reasoning + Read-aloud step-up). */
export const JAN_2027_PROVIDER_PRICES: ProviderPriceConfig = {
  ...CURRENT_PROVIDER_PRICES,
  standardInPerM: 1.5,
  standardOutPerM: 7.5,
  speechPerSecondUsd: 0.0003,
  speechTextInPerM: 1.0,
};

export type PlanOverride = {
  /** Monthly price in USD (e.g. `9.99`, or yearly ÷ 12 for yearly plans). */
  monthlyPriceUsd: number;
  /** Monthly credit allowance (e.g. `1800`). */
  monthlyCredits: number;
};

export type WhatIfOverrides = {
  /** Overrides keyed by slot id `${plan}|${interval ?? ""}` (e.g. `"STANDARD|month"`). */
  plans: Record<string, PlanOverride>;
  /** Provider price book overrides (defaults to CURRENT_PROVIDER_PRICES). */
  providerPrices: ProviderPriceConfig;
};

export type WhatIfPlanResult = {
  slotKey: string;
  plan: string;
  interval: string | null;
  payingAccounts: number;
  activeAccounts: number;
  baselineMonthlyPriceMicroUsd: number;
  projectedMonthlyPriceMicroUsd: number;
  baselineCreditsPerMonth: number;
  projectedCreditsPerMonth: number;
  baselineValuePerCreditMicroUsd: number;
  projectedValuePerCreditMicroUsd: number;
  baselineMonthlyRevenueMicroUsd: number;
  projectedMonthlyRevenueMicroUsd: number;
  baselineMonthlyRealizedValueMicroUsd: number;
  projectedMonthlyRealizedValueMicroUsd: number;
  baselineMonthlyProviderCostMicroUsd: number;
  projectedMonthlyProviderCostMicroUsd: number;
  baselineMonthlySubMarginMicroUsd: number;
  projectedMonthlySubMarginMicroUsd: number;
  baselineSubMarginPct: number | null;
  projectedSubMarginPct: number | null;
  baselineMonthlyCallMarginMicroUsd: number;
  projectedMonthlyCallMarginMicroUsd: number;
  baselineCallMarginPct: number | null;
  projectedCallMarginPct: number | null;
  projectedMonthlyBreakageMicroUsd: number;
  subMarginDeltaMicroUsd: number;
  callMarginDeltaMicroUsd: number;
};

export type WhatIfSummary = {
  /** Effective provider cost ratio implied by the edited provider price book. */
  providerCostMultiplier: number;
  baselineModelCostMicroUsd: number;
  projectedModelCostMicroUsd: number;
  rows: WhatIfPlanResult[];
  totals: {
    payingAccounts: number;
    baselineMonthlyRevenueMicroUsd: number;
    projectedMonthlyRevenueMicroUsd: number;
    baselineMonthlyRealizedValueMicroUsd: number;
    projectedMonthlyRealizedValueMicroUsd: number;
    baselineMonthlyProviderCostMicroUsd: number;
    projectedMonthlyProviderCostMicroUsd: number;
    baselineMonthlySubMarginMicroUsd: number;
    projectedMonthlySubMarginMicroUsd: number;
    baselineSubMarginPct: number | null;
    projectedSubMarginPct: number | null;
    baselineMonthlyCallMarginMicroUsd: number;
    projectedMonthlyCallMarginMicroUsd: number;
    baselineCallMarginPct: number | null;
    projectedCallMarginPct: number | null;
    projectedMonthlyBreakageMicroUsd: number;
    subMarginDeltaMicroUsd: number;
    callMarginDeltaMicroUsd: number;
  };
};

export function planSlotKey(plan: string, interval: string | null): string {
  return `${plan}|${interval ?? ""}`;
}

export function clampNonNegative(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Estimates provider cost (micro-USD) for one model breakdown row under a
 * given `ProviderPriceConfig`, following the exact A5 §1 formula.
 */
export function estimateModelCostMicroUsd(
  row: Pick<
    KlecxCostBreakdownRow,
    | "key"
    | "inputTokens"
    | "outputTokens"
    | "thoughtTokens"
    | "audioInputTokens"
    | "searchQueries"
    | "audioSeconds"
    | "images"
    | "providerCostMicroUsd"
  >,
  prices: ProviderPriceConfig
): number {
  const inputTokens = clampNonNegative(row.inputTokens);
  const audioTokens = Math.min(
    inputTokens,
    clampNonNegative(row.audioInputTokens)
  );
  const textInputTokens = inputTokens - audioTokens;
  const outputTokens =
    clampNonNegative(row.outputTokens) + clampNonNegative(row.thoughtTokens);
  const searchQueries = clampNonNegative(row.searchQueries);
  const searchCostUsd =
    searchQueries * clampNonNegative(prices.perSearchQueryUsd);

  if (row.key === "image-standard") {
    const usd =
      clampNonNegative(row.images) * clampNonNegative(prices.perImageUsd) +
      searchCostUsd;
    return Math.round(usd * MICRO_USD_PER_USD);
  }

  if (row.key === "speech-natural") {
    const usd =
      clampNonNegative(row.audioSeconds) *
        clampNonNegative(prices.speechPerSecondUsd) +
      (inputTokens * clampNonNegative(prices.speechTextInPerM)) / 1_000_000;
    return Math.round(usd * MICRO_USD_PER_USD);
  }

  if (row.key === "text-standard") {
    // Standard has no audio price of its own: Klecx (`generationCostUsd`)
    // prices its audio input tokens at the text input price.
    const usd =
      (textInputTokens * clampNonNegative(prices.standardInPerM) +
        audioTokens * clampNonNegative(prices.standardInPerM) +
        outputTokens * clampNonNegative(prices.standardOutPerM)) /
        1_000_000 +
      searchCostUsd;
    return Math.round(usd * MICRO_USD_PER_USD);
  }

  if (row.key === "text-economy" || row.key === "audio-transcribe") {
    const usd =
      (textInputTokens * clampNonNegative(prices.economyInPerM) +
        audioTokens * clampNonNegative(prices.economyAudioInPerM) +
        outputTokens * clampNonNegative(prices.economyOutPerM)) /
        1_000_000 +
      searchCostUsd;
    return Math.round(usd * MICRO_USD_PER_USD);
  }

  // Unknown future model key: keep recorded provider cost unchanged.
  return Math.round(clampNonNegative(row.providerCostMicroUsd));
}

/**
 * Computes the effective provider cost multiplier comparing `editedPrices`
 * against `CURRENT_PROVIDER_PRICES` on the observed model-level usage breakdown.
 */
export function computeProviderCostMultiplier(
  modelRows: readonly Pick<
    KlecxCostBreakdownRow,
    | "key"
    | "inputTokens"
    | "outputTokens"
    | "thoughtTokens"
    | "audioInputTokens"
    | "searchQueries"
    | "audioSeconds"
    | "images"
    | "providerCostMicroUsd"
  >[],
  editedPrices: ProviderPriceConfig,
  baselinePrices: ProviderPriceConfig = CURRENT_PROVIDER_PRICES
): {
  multiplier: number;
  baselineModelCostMicroUsd: number;
  projectedModelCostMicroUsd: number;
} {
  let baseline = 0;
  let projected = 0;
  for (const row of modelRows) {
    baseline += estimateModelCostMicroUsd(row, baselinePrices);
    projected += estimateModelCostMicroUsd(row, editedPrices);
  }
  const multiplier = baseline > 0 ? projected / baseline : 1;
  return {
    multiplier,
    baselineModelCostMicroUsd: baseline,
    projectedModelCostMicroUsd: projected,
  };
}

/** Builds initial What-if plan overrides directly from Klecx unit economics rows. */
export function initialPlanOverrides(
  rows: readonly KlecxUnitEconomicsRow[]
): Record<string, PlanOverride> {
  const map: Record<string, PlanOverride> = {};
  for (const r of rows) {
    map[planSlotKey(r.plan, r.interval)] = {
      monthlyPriceUsd:
        Math.round((r.planPriceMonthlyMicroUsd / MICRO_USD_PER_USD) * 100) /
        100,
      monthlyCredits: r.planCreditsPerMonth,
    };
  }
  return map;
}

function safeMarginPct(margin: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((margin / denominator) * 10_000) / 10_000;
}

/**
 * Projects 30-day (monthly) unit economics & business margin given:
 *  - `unitRows`: Klecx unit-economics rows for `rangeDays` (normalized to 30 days)
 *  - `modelRows`: Klecx breakdown-by-model rows for the same baseline window
 *  - `overrides`: user-edited plan prices, credits, and provider prices
 */
export function computeWhatIfProjection(
  unitRows: readonly KlecxUnitEconomicsRow[],
  modelRows: readonly KlecxCostBreakdownRow[],
  rangeDays: number,
  overrides: WhatIfOverrides,
  baselinePrices: ProviderPriceConfig = CURRENT_PROVIDER_PRICES
): WhatIfSummary {
  const monthScale = rangeDays > 0 ? 30 / rangeDays : 1;
  const { multiplier, baselineModelCostMicroUsd, projectedModelCostMicroUsd } =
    computeProviderCostMultiplier(
      modelRows,
      overrides.providerPrices,
      baselinePrices
    );

  let totalPaying = 0;
  let totalBaseRev = 0;
  let totalProjRev = 0;
  let totalBaseRealized = 0;
  let totalProjRealized = 0;
  let totalBaseCost = 0;
  let totalProjCost = 0;

  const rows: WhatIfPlanResult[] = unitRows.map((r) => {
    const slotKey = planSlotKey(r.plan, r.interval);
    const isFree = r.plan === "FREE";
    const override = overrides.plans[slotKey];

    const baselinePriceMicro = r.planPriceMonthlyMicroUsd;
    const projectedPriceMicro = isFree
      ? 0
      : override
        ? Math.round(
            clampNonNegative(override.monthlyPriceUsd) * MICRO_USD_PER_USD
          )
        : baselinePriceMicro;

    const baselineCredits = r.planCreditsPerMonth;
    const projectedCredits = override
      ? Math.max(0, Math.round(clampNonNegative(override.monthlyCredits)))
      : baselineCredits;

    const baselineVpc =
      !isFree && baselineCredits > 0
        ? Math.round(baselinePriceMicro / baselineCredits)
        : 0;
    const projectedVpc =
      !isFree && projectedCredits > 0
        ? Math.round(projectedPriceMicro / projectedCredits)
        : 0;

    // Monthly subscription run-rate at current paying accounts (MRR).
    const baselineMonthlyRev = isFree
      ? 0
      : r.payingAccounts * baselinePriceMicro;
    const projectedMonthlyRev = isFree
      ? 0
      : r.payingAccounts * projectedPriceMicro;

    // Normalize observed credits & realized value to 30 days.
    const baselineMonthlyRealized = Math.round(
      r.totalRealizedValueMicroUsd * monthScale
    );
    const normalizedCreditsCharged = r.totalCreditsCharged * monthScale;

    let projectedMonthlyRealized = 0;
    if (!isFree && projectedCredits > 0) {
      if (
        baselineMonthlyRealized > 0 &&
        baselinePriceMicro > 0 &&
        baselineCredits > 0
      ) {
        // Scale observed realized value by (new $/credit ÷ old $/credit),
        // preserving A5 §2 (admin-granted top-up credits remain $0).
        const oldExactVpc = baselinePriceMicro / baselineCredits;
        const newExactVpc = projectedPriceMicro / projectedCredits;
        projectedMonthlyRealized = Math.round(
          baselineMonthlyRealized * (newExactVpc / oldExactVpc)
        );
      } else if (normalizedCreditsCharged > 0) {
        projectedMonthlyRealized = Math.round(
          normalizedCreditsCharged * (projectedPriceMicro / projectedCredits)
        );
      }
    }

    const baselineMonthlyCost = Math.round(
      r.totalProviderCostMicroUsd * monthScale
    );
    const projectedMonthlyCost = Math.round(baselineMonthlyCost * multiplier);

    const baselineSubMargin = baselineMonthlyRev - baselineMonthlyCost;
    const projectedSubMargin = projectedMonthlyRev - projectedMonthlyCost;
    const baselineCallMargin = baselineMonthlyRealized - baselineMonthlyCost;
    const projectedCallMargin = projectedMonthlyRealized - projectedMonthlyCost;

    totalPaying += r.payingAccounts;
    totalBaseRev += baselineMonthlyRev;
    totalProjRev += projectedMonthlyRev;
    totalBaseRealized += baselineMonthlyRealized;
    totalProjRealized += projectedMonthlyRealized;
    totalBaseCost += baselineMonthlyCost;
    totalProjCost += projectedMonthlyCost;

    return {
      slotKey,
      plan: r.plan,
      interval: r.interval,
      payingAccounts: r.payingAccounts,
      activeAccounts: r.activeAccounts,
      baselineMonthlyPriceMicroUsd: baselinePriceMicro,
      projectedMonthlyPriceMicroUsd: projectedPriceMicro,
      baselineCreditsPerMonth: baselineCredits,
      projectedCreditsPerMonth: projectedCredits,
      baselineValuePerCreditMicroUsd: baselineVpc,
      projectedValuePerCreditMicroUsd: projectedVpc,
      baselineMonthlyRevenueMicroUsd: baselineMonthlyRev,
      projectedMonthlyRevenueMicroUsd: projectedMonthlyRev,
      baselineMonthlyRealizedValueMicroUsd: baselineMonthlyRealized,
      projectedMonthlyRealizedValueMicroUsd: projectedMonthlyRealized,
      baselineMonthlyProviderCostMicroUsd: baselineMonthlyCost,
      projectedMonthlyProviderCostMicroUsd: projectedMonthlyCost,
      baselineMonthlySubMarginMicroUsd: baselineSubMargin,
      projectedMonthlySubMarginMicroUsd: projectedSubMargin,
      baselineSubMarginPct: safeMarginPct(
        baselineSubMargin,
        baselineMonthlyRev
      ),
      projectedSubMarginPct: safeMarginPct(
        projectedSubMargin,
        projectedMonthlyRev
      ),
      baselineMonthlyCallMarginMicroUsd: baselineCallMargin,
      projectedMonthlyCallMarginMicroUsd: projectedCallMargin,
      baselineCallMarginPct: safeMarginPct(
        baselineCallMargin,
        baselineMonthlyRealized
      ),
      projectedCallMarginPct: safeMarginPct(
        projectedCallMargin,
        projectedMonthlyRealized
      ),
      projectedMonthlyBreakageMicroUsd:
        projectedMonthlyRev - projectedMonthlyRealized,
      subMarginDeltaMicroUsd: projectedSubMargin - baselineSubMargin,
      callMarginDeltaMicroUsd: projectedCallMargin - baselineCallMargin,
    };
  });

  const totalBaseSubMargin = totalBaseRev - totalBaseCost;
  const totalProjSubMargin = totalProjRev - totalProjCost;
  const totalBaseCallMargin = totalBaseRealized - totalBaseCost;
  const totalProjCallMargin = totalProjRealized - totalProjCost;

  return {
    providerCostMultiplier: multiplier,
    baselineModelCostMicroUsd,
    projectedModelCostMicroUsd,
    rows,
    totals: {
      payingAccounts: totalPaying,
      baselineMonthlyRevenueMicroUsd: totalBaseRev,
      projectedMonthlyRevenueMicroUsd: totalProjRev,
      baselineMonthlyRealizedValueMicroUsd: totalBaseRealized,
      projectedMonthlyRealizedValueMicroUsd: totalProjRealized,
      baselineMonthlyProviderCostMicroUsd: totalBaseCost,
      projectedMonthlyProviderCostMicroUsd: totalProjCost,
      baselineMonthlySubMarginMicroUsd: totalBaseSubMargin,
      projectedMonthlySubMarginMicroUsd: totalProjSubMargin,
      baselineSubMarginPct: safeMarginPct(totalBaseSubMargin, totalBaseRev),
      projectedSubMarginPct: safeMarginPct(totalProjSubMargin, totalProjRev),
      baselineMonthlyCallMarginMicroUsd: totalBaseCallMargin,
      projectedMonthlyCallMarginMicroUsd: totalProjCallMargin,
      baselineCallMarginPct: safeMarginPct(
        totalBaseCallMargin,
        totalBaseRealized
      ),
      projectedCallMarginPct: safeMarginPct(
        totalProjCallMargin,
        totalProjRealized
      ),
      projectedMonthlyBreakageMicroUsd: totalProjRev - totalProjRealized,
      subMarginDeltaMicroUsd: totalProjSubMargin - totalBaseSubMargin,
      callMarginDeltaMicroUsd: totalProjCallMargin - totalBaseCallMargin,
    },
  };
}
