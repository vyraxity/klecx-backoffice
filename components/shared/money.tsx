import {
  formatMicroUsd,
  hasSubCentPrecision,
  parseMicroUsd,
  type MicroUsdInput,
  type MoneyPrecision,
} from "@/lib/format/money";
import { cn } from "@/lib/utils";

export type MoneyProps = {
  /** Amount in integer micro-USD (1 USD = 1,000,000). */
  microUsd: MicroUsdInput;
  precision?: MoneyPrecision;
  /** Prefix positive non-zero amounts with `+` (e.g. margins). */
  signed?: boolean;
  /** Color positive amounts green and negative amounts red. */
  colorize?: boolean;
  fallback?: string;
  className?: string;
};

/**
 * Formats integer micro-USD (guide A5) with tabular numerals. When cents
 * rounding hides sub-cent precision, hover reveals the exact micro-USD value.
 */
export function Money({
  microUsd,
  precision = "cents",
  signed = false,
  colorize = false,
  fallback = "—",
  className,
}: MoneyProps) {
  const parsed = parseMicroUsd(microUsd);
  if (parsed === null) {
    return (
      <span className={cn("text-muted-foreground tabular-nums", className)}>
        {fallback}
      </span>
    );
  }

  const formatted = formatMicroUsd(parsed, { precision, signed });
  const exact =
    precision !== "exact" && hasSubCentPrecision(parsed)
      ? formatMicroUsd(parsed, { precision: "exact", signed })
      : undefined;

  const toneClass = colorize
    ? parsed > 0n
      ? "text-success"
      : parsed < 0n
        ? "text-danger"
        : undefined
    : undefined;

  return (
    <span
      data-micro-usd={parsed.toString()}
      title={exact && exact !== formatted ? exact : undefined}
      className={cn("tabular-nums", toneClass, className)}
    >
      {formatted}
    </span>
  );
}
