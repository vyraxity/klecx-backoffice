import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import {
  EstimatedBadge,
  FormulaTooltip,
} from "@/components/costs/formula-tooltip";
import { formatPercent } from "@/lib/costs/ranges";
import { cn } from "@/lib/utils";

export type KpiCardProps = {
  label: string;
  value: React.ReactNode;
  formula: string;
  estimated?: boolean;
  /** Relative change vs previous period (e.g. `0.12` = +12.0%). */
  deltaPct?: number | null;
  /** Whether an increase is good (`higher`), bad (`lower`, e.g. cost), or neutral. */
  deltaPolarity?: "higher" | "lower" | "neutral";
  /** Label shown next to delta (e.g. "vs prev 30d"). */
  deltaLabel?: string;
  subtext?: React.ReactNode;
  className?: string;
};

/** Summary metric card with A5 formula tooltip, estimated badge, and period delta. */
export function KpiCard({
  label,
  value,
  formula,
  estimated = false,
  deltaPct,
  deltaPolarity = "neutral",
  deltaLabel,
  subtext,
  className,
}: KpiCardProps) {
  const showDelta = deltaPct !== undefined;
  const isPositive = typeof deltaPct === "number" && deltaPct > 0.0005;
  const isNegative = typeof deltaPct === "number" && deltaPct < -0.0005;

  const deltaTone =
    !isPositive && !isNegative
      ? "text-muted-foreground"
      : deltaPolarity === "higher"
        ? isPositive
          ? "text-success"
          : "text-danger"
        : deltaPolarity === "lower"
          ? isNegative
            ? "text-success"
            : "text-danger"
          : "text-muted-foreground";

  return (
    <div
      className={cn(
        "bg-card flex flex-col justify-between gap-2 rounded-lg border p-4",
        className
      )}
    >
      {/* Wraps: in a narrow card the badge drops under the label instead of squeezing it. */}
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-muted-foreground text-xs font-medium whitespace-nowrap">
            {label}
          </span>
          <FormulaTooltip label={label} formula={formula} />
        </div>
        {estimated ? <EstimatedBadge className="shrink-0" /> : null}
      </div>

      <div className="text-foreground text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </div>

      {showDelta || subtext ? (
        <div className="space-y-1 text-xs">
          {showDelta ? (
            <div
              className={cn(
                "inline-flex flex-wrap items-center gap-1 font-medium tabular-nums",
                deltaTone
              )}
            >
              {isPositive ? (
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              ) : isNegative ? (
                <ArrowDownRight aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <Minus aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span>
                {deltaPct === null
                  ? "n/a"
                  : formatPercent(deltaPct, { signed: true })}
              </span>
              {deltaLabel ? (
                <span className="text-muted-foreground font-normal">
                  {deltaLabel}
                </span>
              ) : null}
            </div>
          ) : null}
          {subtext ? (
            <div className="text-muted-foreground">{subtext}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
