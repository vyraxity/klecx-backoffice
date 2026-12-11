import type {
  KlecxCostBreakdownBy,
  KlecxCostMetrics,
} from "@/lib/schemas/klecx/costs";

/**
 * Human-readable labels, metric definitions, and A5 formula tooltips shared
 * across Overview and the Costs screens (Step 3.3).
 */

export const KIND_LABELS: Readonly<Record<string, string>> = {
  TEXT: "Text answer",
  ANNOTATION_REPLY: "Ask reply",
  QUESTION_BATCH: "Question queue",
  DOCUMENT_REVIEW: "Document review",
  IMAGE: "Image generation",
  SPEECH: "Read-aloud",
  TRANSCRIPTION: "Voice input",
  TITLE: "Workspace title",
};

export const MODEL_LABELS: Readonly<Record<string, string>> = {
  "text-economy": "Fast & Efficient",
  "text-standard": "Standard Reasoning",
  "image-standard": "Image Standard",
  "audio-transcribe": "Voice Transcription",
  "speech-natural": "Read-aloud Natural",
};

export const PLAN_LABELS: Readonly<Record<string, string>> = {
  FREE: "Free",
  LITE: "Lite",
  STANDARD: "Standard",
  PRO: "Pro",
};

export function labelForKind(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

export function labelForModel(modelKey: string): string {
  return MODEL_LABELS[modelKey] ?? modelKey;
}

export function labelForPlan(plan: string): string {
  return PLAN_LABELS[plan] ?? plan;
}

export function labelForPlanInterval(
  plan: string,
  interval: string | null
): string {
  const base = labelForPlan(plan);
  if (!interval) return base;
  if (interval === "month") return `${base} (Monthly)`;
  if (interval === "year") return `${base} (Yearly)`;
  return `${base} (${interval})`;
}

export function labelForGroupKey(
  by: KlecxCostBreakdownBy,
  key: string
): string {
  if (by === "kind") return labelForKind(key);
  if (by === "model") return labelForModel(key);
  return labelForPlan(key);
}

/** Guide A5 formula explanations shown in hover/focus tooltips on every metric. */
export const COST_FORMULAS = {
  providerCost:
    "Estimated provider cost (A5 §1): per-call usage × dated provider price book (text/audio input + output/thought tokens, search queries at $14/1k worst-case before free tier, images, and read-aloud audio seconds + TTS text tokens).",
  realizedValue:
    "Realized value (A5 §2): credits drawn from a paid plan allowance × payer's USD per credit (plan monthly price ÷ monthly credits; yearly ÷ 12 ÷ credits). Free allowances and admin-granted credits are valued at $0.",
  listValue:
    "List value (A5 §2): credits charged × $0.002 (CREDIT_USD), the credit catalog's list rate.",
  callMargin:
    "Estimated call margin (A5 §3): realized value − estimated provider cost. Margin % = (realized value − provider cost) ÷ realized value.",
  listMargin:
    "Estimated list margin (A5 §3): list value − estimated provider cost. Shows whether the credit price list covers provider prices.",
  netRevenueBeforeFees:
    "Net revenue before fees (A5 §4): ex-tax gross subscription payments (subscription.paid minus sales tax/VAT) − ex-tax refunds.",
  netRevenue:
    "Net revenue (A5 §4): ex-tax gross subscription payments − ex-tax refunds − Creem's payment fees. Creem doesn't report its fee, so it is estimated with the rate in Costs → Cost settings (percent of what buyers paid, tax included, + a fixed amount per payment; default 3.9 % + $0.40), as in the Monthly P&L.",
  breakage:
    "Unused credits / breakage (A5 §4): net revenue before fees − realized value consumed in the period. Shows paid revenue not yet used as credits.",
  searchFreeTier:
    "Search free tier (A5 §3): Google Search grounding includes 5,000 free requests/month account-wide (1,500 daily cap). Per-call costs count searches worst-case without the free tier; monthly free-tier credit reduces effective search cost.",
  creditsUsed:
    "Net credits charged across settled AI calls (RESERVE + SETTLE + RELEASE ledger rows; generations.charged_credits).",
  payingAccounts:
    "Active paying accounts captured in Klecx's latest daily usage snapshot for the range, split by plan tier (Lite, Standard, Pro).",
  valuePerCredit:
    "Plan USD per credit (A5 §2): effective monthly plan price ÷ monthly credit allowance ($0 for Free).",
  avgCostPerPayingAccount:
    "Estimated total provider cost for the plan ÷ paying accounts (or active accounts for Free) in the selected range.",
  costDistribution:
    "Estimated provider cost per active account with AI usage in the range (mean, median p50, and p95).",
  marginPerAccount:
    "Estimated margin per account: net revenue per paying account (before payment fees) − mean estimated provider cost per active account.",
  accountsOverPayment:
    "Accounts whose estimated provider cost in the selected range exceeded their prorated plan payment (plan monthly price × days ÷ 30).",
  avgCostPerCall: "Estimated provider cost ÷ total calls in the group.",
  costPer1kOutputTokens:
    "Estimated provider cost × 1,000 ÷ output tokens in the group.",
} as const;

export const EXPLORER_METRICS = [
  "providerCost",
  "credits",
  "realizedValue",
  "margin",
  "calls",
  "tokens",
  "searches",
  "audioSeconds",
] as const;

export type ExplorerMetric = (typeof EXPLORER_METRICS)[number];

export type ExplorerMetricDef = {
  key: ExplorerMetric;
  label: string;
  shortLabel: string;
  unit: "microUsd" | "credits" | "count" | "seconds";
  estimated: boolean;
  formula: string;
  extract: (m: KlecxCostMetrics) => number;
};

export function totalTokensOf(m: KlecxCostMetrics): number {
  return m.inputTokens + m.outputTokens + m.thoughtTokens;
}

export const EXPLORER_METRIC_DEFS: Readonly<
  Record<ExplorerMetric, ExplorerMetricDef>
> = {
  providerCost: {
    key: "providerCost",
    label: "Provider cost (est.)",
    shortLabel: "Provider cost",
    unit: "microUsd",
    estimated: true,
    formula: COST_FORMULAS.providerCost,
    extract: (m) => m.providerCostMicroUsd,
  },
  credits: {
    key: "credits",
    label: "Credits charged",
    shortLabel: "Credits",
    unit: "credits",
    estimated: false,
    formula: COST_FORMULAS.creditsUsed,
    extract: (m) => m.creditsCharged,
  },
  realizedValue: {
    key: "realizedValue",
    label: "Realized value",
    shortLabel: "Realized value",
    unit: "microUsd",
    estimated: false,
    formula: COST_FORMULAS.realizedValue,
    extract: (m) => m.realizedValueMicroUsd,
  },
  margin: {
    key: "margin",
    label: "Call margin (est.)",
    shortLabel: "Call margin",
    unit: "microUsd",
    estimated: true,
    formula: COST_FORMULAS.callMargin,
    extract: (m) => m.marginMicroUsd,
  },
  calls: {
    key: "calls",
    label: "Calls",
    shortLabel: "Calls",
    unit: "count",
    estimated: false,
    formula: "Total finished AI calls (completed, failed, and cancelled).",
    extract: (m) => m.calls,
  },
  tokens: {
    key: "tokens",
    label: "Tokens",
    shortLabel: "Tokens",
    unit: "count",
    estimated: false,
    formula:
      "Total input tokens (including audio input tokens) + output tokens + thought tokens.",
    extract: totalTokensOf,
  },
  searches: {
    key: "searches",
    label: "Grounded searches",
    shortLabel: "Searches",
    unit: "count",
    estimated: false,
    formula:
      "Executed grounded web search requests (counts against the 5,000/month free tier and 1,500/day cap).",
    extract: (m) => m.searches,
  },
  audioSeconds: {
    key: "audioSeconds",
    label: "Audio seconds",
    shortLabel: "Audio (s)",
    unit: "seconds",
    estimated: false,
    formula: "Synthesized read-aloud audio seconds (completed SPEECH calls).",
    extract: (m) => m.audioSeconds,
  },
};

export function isExplorerMetric(v: string | undefined): v is ExplorerMetric {
  return Boolean(v && v in EXPLORER_METRIC_DEFS);
}
