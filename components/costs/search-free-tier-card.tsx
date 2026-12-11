import { Search } from "lucide-react";
import { FormulaTooltip } from "@/components/costs/formula-tooltip";
import { StatusBadge } from "@/components/shared";
import { COST_FORMULAS } from "@/lib/costs/labels";
import { formatCount, formatPercent } from "@/lib/costs/ranges";
import type { KlecxCostSummary } from "@/lib/schemas/klecx/costs";
import { cn } from "@/lib/utils";

export type SearchFreeTierCardProps = {
  searches: KlecxCostSummary["searches"];
  className?: string;
};

/**
 * Grounded search free-tier & daily cap tracker (guide A5 §3 & Step 3.3):
 * shows month-to-date requests vs 5,000 free/month and today's requests (UTC)
 * vs the 1,500/day provider cap.
 */
export function SearchFreeTierCard({
  searches,
  className,
}: SearchFreeTierCardProps) {
  const mtdRatio =
    searches.freeRequestsPerMonth > 0
      ? searches.monthToDateRequests / searches.freeRequestsPerMonth
      : 0;
  const dailyRatio =
    searches.dailyRequestCap > 0
      ? searches.todayRequests / searches.dailyRequestCap
      : 0;

  const mtdPctClamped = Math.min(100, Math.round(mtdRatio * 100));
  const dailyPctClamped = Math.min(100, Math.round(dailyRatio * 100));

  const mtdTone =
    mtdRatio >= 1 ? "danger" : mtdRatio >= 0.8 ? "warning" : "success";
  const dailyTone =
    dailyRatio >= 1 ? "danger" : dailyRatio >= 0.8 ? "warning" : "info";

  return (
    <section className={cn("bg-card rounded-lg border p-4", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Search
            aria-hidden="true"
            className="text-muted-foreground h-4 w-4 shrink-0"
          />
          <h2 className="text-sm font-semibold">
            Grounded search free tier &amp; daily cap
          </h2>
          <FormulaTooltip
            label="Grounded search free tier"
            formula={COST_FORMULAS.searchFreeTier}
          />
        </div>
        <span className="text-muted-foreground text-xs">
          Per-call costs count searches worst-case (without free tier)
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Month-to-date vs 5,000 free */}
        <div className="space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">
              Month-to-date ({searches.month} UTC)
            </span>
            <StatusBadge tone={mtdTone}>
              {searches.freeRequestsRemaining > 0
                ? `${formatCount(searches.freeRequestsRemaining)} free left`
                : "Free tier exhausted"}
            </StatusBadge>
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-semibold">
              {formatCount(searches.monthToDateRequests)}{" "}
              <span className="text-muted-foreground text-xs font-normal">
                / {formatCount(searches.freeRequestsPerMonth)} free requests
              </span>
            </span>
            <span className="text-muted-foreground text-xs font-medium">
              {formatPercent(mtdRatio)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Month-to-date grounded search requests against monthly free tier"
            aria-valuenow={searches.monthToDateRequests}
            aria-valuemin={0}
            aria-valuemax={searches.freeRequestsPerMonth}
            className="bg-muted h-2 w-full overflow-hidden rounded-full"
          >
            <div
              className={cn(
                "h-full rounded-full transition-all",
                mtdTone === "danger"
                  ? "bg-danger"
                  : mtdTone === "warning"
                    ? "bg-warning"
                    : "bg-success"
              )}
              style={{ width: `${mtdPctClamped}%` }}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            {formatCount(searches.monthToDateQueries)} executed search queries
            this month.{" "}
            {searches.monthToDateRequests <= searches.freeRequestsPerMonth
              ? "All month-to-date requests fall inside the 5,000/month free tier ($0 after free tier)."
              : `${formatCount(searches.monthToDateRequests - searches.freeRequestsPerMonth)} requests above the free tier are billed at $14/1,000 queries.`}
          </p>
        </div>

        {/* Today vs 1,500 daily cap */}
        <div className="space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">
              Today ({searches.today} UTC)
            </span>
            <StatusBadge tone={dailyTone}>
              {formatCount(
                Math.max(0, searches.dailyRequestCap - searches.todayRequests)
              )}{" "}
              remaining
            </StatusBadge>
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-lg font-semibold">
              {formatCount(searches.todayRequests)}{" "}
              <span className="text-muted-foreground text-xs font-normal">
                / {formatCount(searches.dailyRequestCap)} daily cap
              </span>
            </span>
            <span className="text-muted-foreground text-xs font-medium">
              {formatPercent(dailyRatio)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Today's grounded search requests against daily cap"
            aria-valuenow={searches.todayRequests}
            aria-valuemin={0}
            aria-valuemax={searches.dailyRequestCap}
            className="bg-muted h-2 w-full overflow-hidden rounded-full"
          >
            <div
              className={cn(
                "h-full rounded-full transition-all",
                dailyTone === "danger"
                  ? "bg-danger"
                  : dailyTone === "warning"
                    ? "bg-warning"
                    : "bg-info"
              )}
              style={{ width: `${dailyPctClamped}%` }}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            Account-wide daily ceiling enforced by the search grounding provider
            (UTC day).
          </p>
        </div>
      </div>
    </section>
  );
}
