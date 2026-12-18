/**
 * Step 6.2 — human-readable labels and formatters for Operations → Metrics.
 */

export const LIMIT_KIND_LABELS: Readonly<Record<string, string>> = {
  DAILY_CREDIT_CAP: "Daily credit cap",
  CONCURRENCY: "Concurrent AI calls",
  SEARCH_CAP: "Daily web search cap",
  VOICE_CAP: "Daily voice input cap",
  READ_ALOUD_CAP: "Daily read-aloud cap",
};

export const LIMIT_KIND_DESCRIPTIONS: Readonly<Record<string, string>> = {
  DAILY_CREDIT_CAP:
    "Workspace owner reached their plan's daily credit spending cap.",
  CONCURRENCY:
    "Workspace owner reached their plan's maximum simultaneous AI calls.",
  SEARCH_CAP:
    "Person reached the workspace owner's daily grounded web-search limit.",
  VOICE_CAP:
    "Person reached their plan's daily voice transcription duration limit.",
  READ_ALOUD_CAP:
    "Person reached their plan's daily natural-voice read-aloud duration limit.",
};

export const FAILURE_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  provider_quota: "Provider quota / rate limit",
  rate_limited: "Rate limited",
  provider_timeout: "Provider timeout",
  timeout: "Timeout",
  provider_unavailable: "Provider unavailable",
  provider_error: "Provider error",
  safety_blocked: "Safety / content filter",
  content_blocked: "Content blocked",
  invalid_request: "Invalid provider request",
  reaped_stale: "Stale / reaped generation",
  stream_interrupted: "Stream interrupted",
  unknown: "Uncategorized failure",
};

export function labelForLimitKind(kind: string): string {
  return LIMIT_KIND_LABELS[kind] ?? kind;
}

export function labelForFailureCategory(code: string): string {
  return FAILURE_CATEGORY_LABELS[code] ?? code;
}

const MS_FMT = new Intl.NumberFormat("en-US");
const SEC_FMT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats latency in milliseconds (`420` → `"420 ms"`, `1850` → `"1.85 s"`). */
export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1_000) return `${MS_FMT.format(Math.round(ms))} ms`;
  return `${SEC_FMT.format(ms / 1_000)} s`;
}

/** Converts a Klecx metrics USD float (rounded to ≤ 4 decimals) to integer micro-USD for `<Money>`. */
export function usdToMicroUsd(usd: number | null | undefined): bigint {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return 0n;
  return BigInt(Math.round(usd * 1_000_000));
}
