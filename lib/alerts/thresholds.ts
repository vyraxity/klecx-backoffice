import type { KlecxThresholdValues } from "@/lib/schemas/klecx/monitoring";

/**
 * Step 6.3 — the threshold editor's fields (Operations → Alerts →
 * Thresholds). Ranges mirror Klecx's `monitoringThresholdsSchema`
 * (`server/monitoring/thresholds.ts` there), which decides. Shares are edited
 * as percentages. The monthly AI budget isn't here: Costs → Budgets sets it.
 */

export type ThresholdUnit = "count" | "percent" | "usd" | "minutes" | "days" | "times" | "intervals";

export type ThresholdField = {
  /** `accountCostUsd.FREE` style for the per-plan values. */
  key: string;
  label: string;
  help: string;
  unit: ThresholdUnit;
  min: number;
  max: number;
  integer: boolean;
  /** The alerts it changes (registry keys in `lib/alerts/kinds.ts`). */
  alerts: string[];
};

const plan = (p: "FREE" | "LITE" | "STANDARD" | "PRO", label: string): ThresholdField => ({
  key: `accountCostUsd.${p}`,
  label: `One account's 24-hour cost, ${label}`,
  help: `Provider cost of one account on ${label} in the last 24 hours.`,
  unit: "usd",
  min: 0.01,
  max: 100_000,
  integer: false,
  alerts: ["account_cost"],
});

export const THRESHOLD_FIELDS: readonly ThresholdField[] = [
  { key: "providerMinCalls", label: "Provider calls before the error rate counts", help: "AI calls in the last hour before the failure share is judged.", unit: "count", min: 1, max: 100_000, integer: true, alerts: ["provider_errors"] },
  { key: "providerFailureRate", label: "Provider failure share", help: "Share of the last hour's AI calls that failed on the provider's side.", unit: "percent", min: 1, max: 100, integer: false, alerts: ["provider_errors"] },
  { key: "providerQuotaCount", label: "Quota refusals in an hour", help: "Rate-limit or quota refusals from the provider in the last hour.", unit: "count", min: 1, max: 100_000, integer: true, alerts: ["provider_quota"] },
  plan("FREE", "Free"),
  plan("LITE", "Lite"),
  plan("STANDARD", "Standard"),
  plan("PRO", "Pro"),
  { key: "costToRevenue", label: "Cost against revenue", help: "Last 24 hours' provider cost as a share of the average daily revenue (last 30 days).", unit: "percent", min: 5, max: 1000, integer: false, alerts: ["cost_vs_revenue"] },
  { key: "costDailySpikeMultiplier", label: "Daily cost spike", help: "Today's provider cost against the 14-day daily average.", unit: "times", min: 1.1, max: 100, integer: false, alerts: ["cost_daily_spike"] },
  { key: "costDailySpikeMinUsd", label: "Daily cost spike, minimum", help: "Today's provider cost must also reach this before the spike alert fires.", unit: "usd", min: 0, max: 1_000_000, integer: false, alerts: ["cost_daily_spike"] },
  { key: "accountCostSpikeUsd", label: "One account's cost today", help: "Above this, or above the account's plan's monthly price, whichever is lower.", unit: "usd", min: 0.01, max: 100_000, integer: false, alerts: ["account_cost_spike"] },
  { key: "planMarginMinCalls", label: "Calls before a plan's margin counts", help: "A paid plan's calls in the last 7 days before a negative margin alerts.", unit: "count", min: 1, max: 1_000_000, integer: true, alerts: ["plan_margin_negative"] },
  { key: "limitAbuseDays", label: "Days hitting a plan limit", help: "Different days out of the last 7 on which one person hit the same plan limit.", unit: "days", min: 1, max: 7, integer: true, alerts: ["limit_abuse"] },
  { key: "searchCapShare", label: "Daily web search cap, warning", help: "Share of the provider's 1,500 daily grounded searches that warns.", unit: "percent", min: 10, max: 100, integer: false, alerts: ["search_cap_near"] },
  { key: "stuckMinutes", label: "AI call still running after", help: "An AI call still running after this long (the cleanup job isn't running).", unit: "minutes", min: 1, max: 1440, integer: true, alerts: ["stuck_generations"] },
  { key: "webhookStuckMinutes", label: "Billing webhook unprocessed after", help: "A Creem webhook received but not processed after this long.", unit: "minutes", min: 1, max: 1440, integer: true, alerts: ["webhook_failures"] },
  { key: "jobStuckMinutes", label: "Background job run still running after", help: "A job run still running after this long (its function was stopped).", unit: "minutes", min: 1, max: 1440, integer: true, alerts: ["job_stuck"] },
  { key: "jobOverdueIntervals", label: "Background job overdue after", help: "A job with no successful run for this many of its intervals (plus 30 minutes).", unit: "intervals", min: 1, max: 50, integer: true, alerts: ["job_overdue"] },
  { key: "dbConnectionShare", label: "Database connections in use", help: "Share of the database's maximum connections in use.", unit: "percent", min: 10, max: 100, integer: false, alerts: ["db_connections"] },
];

export const UNIT_SUFFIX: Record<ThresholdUnit, string> = {
  count: "",
  percent: "%",
  usd: "USD",
  minutes: "min",
  days: "days",
  times: "×",
  intervals: "intervals",
};

/** The value a field shows (shares as percentages). */
export function fieldValue(values: KlecxThresholdValues, field: ThresholdField): number {
  const raw = field.key.startsWith("accountCostUsd.")
    ? values.accountCostUsd[field.key.split(".")[1] as keyof KlecxThresholdValues["accountCostUsd"]]
    : (values[field.key as keyof KlecxThresholdValues] as number);
  return field.unit === "percent" ? Math.round(raw * 10_000) / 100 : raw;
}

export type ThresholdPatch = Partial<Omit<KlecxThresholdValues, "monthlyAiBudgetMicroUsd">>;

/**
 * The patch Klecx gets from the form's values (field key → number as shown),
 * with only the fields that differ from `current`. Throws a message naming the
 * first field out of range.
 */
export function buildThresholdPatch(current: KlecxThresholdValues, input: Record<string, unknown>): ThresholdPatch {
  const patch: Record<string, unknown> = {};
  const plans: Record<string, number> = { ...current.accountCostUsd };
  let plansChanged = false;
  for (const field of THRESHOLD_FIELDS) {
    if (!(field.key in input)) continue;
    const shown = typeof input[field.key] === "number" ? (input[field.key] as number) : Number(input[field.key]);
    if (!Number.isFinite(shown) || shown < field.min || shown > field.max || (field.integer && !Number.isInteger(shown))) {
      throw new Error(
        `${field.label}: enter ${field.integer ? "a whole number" : "a number"} from ${field.min} to ${field.max.toLocaleString("en-US")}.`
      );
    }
    if (shown === fieldValue(current, field)) continue;
    const value = field.unit === "percent" ? Math.round(shown * 100) / 10_000 : shown;
    if (field.key.startsWith("accountCostUsd.")) {
      plans[field.key.split(".")[1]!] = value;
      plansChanged = true;
    } else {
      patch[field.key] = value;
    }
  }
  if (plansChanged) patch.accountCostUsd = plans;
  return patch as ThresholdPatch;
}
