import type { KlecxCostBreakdownRow } from "@/lib/schemas/klecx/costs";
import { totalTokensOf } from "@/lib/costs/labels";

export const EXPLORER_SORT_KEYS = [
  "key",
  "calls",
  "providerCost",
  "costShare",
  "credits",
  "realizedValue",
  "margin",
  "marginPct",
  "avgCostPerCall",
  "costPer1kOutput",
  "tokens",
  "searches",
  "audioSeconds",
] as const;

export type ExplorerSortKey = (typeof EXPLORER_SORT_KEYS)[number];

export function isExplorerSortKey(v: string | undefined): v is ExplorerSortKey {
  return Boolean(v && (EXPLORER_SORT_KEYS as readonly string[]).includes(v));
}

function sortValue(
  row: KlecxCostBreakdownRow,
  key: ExplorerSortKey
): number | string {
  switch (key) {
    case "key":
      return row.key;
    case "calls":
      return row.calls;
    case "providerCost":
      return row.providerCostMicroUsd;
    case "costShare":
      return row.costSharePct ?? -Infinity;
    case "credits":
      return row.creditsCharged;
    case "realizedValue":
      return row.realizedValueMicroUsd;
    case "margin":
      return row.marginMicroUsd;
    case "marginPct":
      return row.marginPct ?? -Infinity;
    case "avgCostPerCall":
      return row.avgCostPerCallMicroUsd ?? -Infinity;
    case "costPer1kOutput":
      return row.costPer1kOutputTokensMicroUsd ?? -Infinity;
    case "tokens":
      return totalTokensOf(row);
    case "searches":
      return row.searches;
    case "audioSeconds":
      return row.audioSeconds;
  }
}

export function sortBreakdownRows(
  rows: readonly KlecxCostBreakdownRow[],
  sortKey: ExplorerSortKey = "providerCost",
  dir: "asc" | "desc" = "desc"
): KlecxCostBreakdownRow[] {
  const mult = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, sortKey);
    const vb = sortValue(b, sortKey);
    if (typeof va === "string" && typeof vb === "string") {
      return va.localeCompare(vb) * mult;
    }
    const diff = Number(va) - Number(vb);
    if (diff !== 0) return diff * mult;
    return a.key.localeCompare(b.key);
  });
}
