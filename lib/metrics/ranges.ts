import {
  addUtcDays,
  diffUtcDaysInclusive,
  isValidUtcDay,
  lastMonthUtcRange,
  lastNDaysUtcRange,
  monthToDateUtcRange,
  type CostRangePreset,
  type ResolvedCostRange,
} from "@/lib/costs/ranges";

/**
 * Step 6.2 — UTC calendar-day range resolution for Operations → Metrics.
 *
 * Klecx's `GET /api/v1/admin/metrics` and `GET /api/v1/admin/limit-hits` allow
 * at most `MAX_METRICS_DAYS = 92` days and treat `to` as an **exclusive** upper
 * bound (`[from, to)`). In the UI we work with inclusive UTC calendar days
 * (`[range.from, range.to]`) and convert `to` to `addUtcDays(range.to, 1)` when
 * calling Klecx.
 */

export const MAX_METRICS_DAYS = 92;

export type MetricsRangePreset = CostRangePreset;
export type ResolvedMetricsRange = ResolvedCostRange;

function firstParam(
  params: Record<string, string | string[] | undefined>,
  key: string
): string | undefined {
  const v = params[key];
  const raw = Array.isArray(v) ? v[0] : v;
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

export function metricsRangeForPreset(
  preset: Exclude<MetricsRangePreset, "custom">,
  now = new Date()
): ResolvedMetricsRange {
  if (preset === "7d") return { preset, ...lastNDaysUtcRange(7, now) };
  if (preset === "30d") return { preset, ...lastNDaysUtcRange(30, now) };
  if (preset === "90d") return { preset, ...lastNDaysUtcRange(90, now) };
  if (preset === "month") return { preset, ...monthToDateUtcRange(now) };
  return { preset, ...lastMonthUtcRange(now) };
}

/**
 * Parses URL search params (`preset`, `from`, `to`) into a valid UTC day range
 * of 1–92 inclusive days. Falls back safely to `30d` if absent or out of bounds.
 */
export function parseMetricsRangeParams(
  params: Record<string, string | string[] | undefined>,
  now = new Date()
): ResolvedMetricsRange {
  const rawPreset = firstParam(params, "preset");
  const rawFrom = firstParam(params, "from");
  const rawTo = firstParam(params, "to");

  if (
    rawPreset === "7d" ||
    rawPreset === "30d" ||
    rawPreset === "90d" ||
    rawPreset === "month" ||
    rawPreset === "last_month"
  ) {
    return metricsRangeForPreset(rawPreset, now);
  }

  if (isValidUtcDay(rawFrom) && isValidUtcDay(rawTo)) {
    const days = diffUtcDaysInclusive(rawFrom, rawTo);
    if (days >= 1 && days <= MAX_METRICS_DAYS) {
      return { preset: "custom", from: rawFrom, to: rawTo, days };
    }
  }

  return metricsRangeForPreset("30d", now);
}

/**
 * Converts an inclusive UTC day range `[from, to]` into Klecx's half-open
 * `[from, toExclusive)` query parameters (`from=YYYY-MM-DD&to=YYYY-MM-DD`).
 */
export function toKlecxMetricsBounds(range: { from: string; to: string }): {
  from: string;
  to: string;
} {
  return {
    from: range.from,
    to: addUtcDays(range.to, 1),
  };
}

/** Query string linking to Phase 3's Costs screens for the same inclusive UTC range. */
export function costsHrefForRange(
  basePath: "/costs" | "/costs/explorer" | "/costs/plans",
  range: { from: string; to: string },
  extra: Record<string, string> = {}
): string {
  const qs = new URLSearchParams({
    from: range.from,
    to: range.to,
    ...extra,
  });
  return `${basePath}?${qs.toString()}`;
}
