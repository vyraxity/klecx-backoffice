/**
 * UTC calendar-day range resolution, preset helpers, and numeric formatters
 * for the Cost dashboards (guide A5 & Step 3.3). All ranges are inclusive UTC
 * calendar days (`YYYY-MM-DD`), matching Klecx's `resolveCostRange()` (≤ 366 d).
 */

export const COST_RANGE_PRESETS = [
  "7d",
  "30d",
  "90d",
  "month",
  "last_month",
  "custom",
] as const;

export type CostRangePreset = (typeof COST_RANGE_PRESETS)[number];

export const MAX_RANGE_DAYS = 366;
const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ResolvedCostRange = {
  preset: CostRangePreset;
  from: string;
  to: string;
  days: number;
};

export function formatUtcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function isValidUtcDay(raw: string | undefined): raw is string {
  if (!raw || !DAY_RE.test(raw)) return false;
  const d = new Date(`${raw}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && formatUtcDay(d) === raw;
}

export function addUtcDays(day: string, delta: number): string {
  const ms = Date.parse(`${day}T00:00:00.000Z`) + delta * DAY_MS;
  return formatUtcDay(new Date(ms));
}

export function diffUtcDaysInclusive(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((end - start) / DAY_MS) + 1;
}

/** Month-to-date UTC range: `[YYYY-MM-01, today]`. */
export function monthToDateUtcRange(now = new Date()): {
  from: string;
  to: string;
  days: number;
} {
  const to = formatUtcDay(now);
  const from = `${to.slice(0, 7)}-01`;
  return { from, to, days: diffUtcDaysInclusive(from, to) };
}

/** Last full UTC calendar month: `[prevMonth-01, prevMonth-lastDay]`. */
export function lastMonthUtcRange(now = new Date()): {
  from: string;
  to: string;
  days: number;
} {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth(); // 0-indexed
  const firstOfThisMonth = new Date(Date.UTC(y, m, 1));
  const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - DAY_MS);
  const firstOfPrevMonth = new Date(
    Date.UTC(lastOfPrevMonth.getUTCFullYear(), lastOfPrevMonth.getUTCMonth(), 1)
  );
  const from = formatUtcDay(firstOfPrevMonth);
  const to = formatUtcDay(lastOfPrevMonth);
  return { from, to, days: diffUtcDaysInclusive(from, to) };
}

/** Rolling last `n` UTC days ending today (inclusive). */
export function lastNDaysUtcRange(
  n: number,
  now = new Date()
): { from: string; to: string; days: number } {
  const to = formatUtcDay(now);
  const from = addUtcDays(to, -(n - 1));
  return { from, to, days: n };
}

export function rangeForPreset(
  preset: Exclude<CostRangePreset, "custom">,
  now = new Date()
): ResolvedCostRange {
  if (preset === "7d") return { preset, ...lastNDaysUtcRange(7, now) };
  if (preset === "30d") return { preset, ...lastNDaysUtcRange(30, now) };
  if (preset === "90d") return { preset, ...lastNDaysUtcRange(90, now) };
  if (preset === "month") return { preset, ...monthToDateUtcRange(now) };
  return { preset, ...lastMonthUtcRange(now) };
}

function firstParam(
  params: Record<string, string | string[] | undefined>,
  key: string
): string | undefined {
  const v = params[key];
  const raw = Array.isArray(v) ? v[0] : v;
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

/**
 * Parses URL search params (`preset`, `from`, `to`) into a valid UTC day range.
 * Falls back safely to `30d` if inputs are absent, inverted, or exceed 366 days.
 */
export function parseCostRangeParams(
  params: Record<string, string | string[] | undefined>,
  now = new Date()
): ResolvedCostRange {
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
    return rangeForPreset(rawPreset, now);
  }

  if (isValidUtcDay(rawFrom) && isValidUtcDay(rawTo)) {
    const days = diffUtcDaysInclusive(rawFrom, rawTo);
    if (days >= 1 && days <= MAX_RANGE_DAYS) {
      return { preset: "custom", from: rawFrom, to: rawTo, days };
    }
  }

  return rangeForPreset("30d", now);
}

export function costRangeQuery(range: { from: string; to: string }): string {
  const qs = new URLSearchParams({ from: range.from, to: range.to });
  return qs.toString();
}

/** Relative percentage change `(current - previous) / |previous|`, or null when previous is 0. */
export function computeDeltaPct(
  current: number,
  previous: number
): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

const INT_FMT = new Intl.NumberFormat("en-US");
const DEC1_FMT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const COMPACT_FMT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return INT_FMT.format(Math.round(value));
}

export function formatCompactCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (Math.abs(value) < 10_000) return INT_FMT.format(Math.round(value));
  return COMPACT_FMT.format(value);
}

/** Formats a ratio (e.g. `0.425` → `"42.5%"`, or signed `"+42.5%"`). */
export function formatPercent(
  ratio: number | null | undefined,
  opts: { signed?: boolean; decimals?: number } = {}
): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) {
    return "—";
  }
  const pct = ratio * 100;
  const abs = Math.abs(pct);
  const decimals = opts.decimals ?? 1;
  const formatted =
    decimals === 1
      ? DEC1_FMT.format(abs)
      : abs.toFixed(decimals);
  const isZero = Number(formatted) === 0;
  const sign = isZero ? "" : pct < 0 ? "-" : opts.signed ? "+" : "";
  return `${sign}${formatted}%`;
}

export function formatAudioSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return "—";
  }
  if (seconds < 60) return `${DEC1_FMT.format(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  if (mins < 60) return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

/** Short axis label for a UTC day (`"2026-12-05"` → `"Dec 5"`). */
export function formatShortUtcDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return day;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
}
