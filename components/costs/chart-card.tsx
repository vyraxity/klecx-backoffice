"use client";

import { useState } from "react";
import { BarChart3, Table2 } from "lucide-react";
import {
  EstimatedBadge,
  FormulaTooltip,
} from "@/components/costs/formula-tooltip";
import { cn } from "@/lib/utils";

export type ChartCardProps = {
  title: string;
  description?: string;
  formula?: string;
  estimated?: boolean;
  /** Optional extra controls rendered beside the Chart / Table toggle. */
  headerActions?: React.ReactNode;
  /** Recharts visualization (shown in Chart mode). */
  chart: React.ReactNode;
  /** Accessible HTML table (shown in Table mode; required for every chart per guide A6). */
  table: React.ReactNode;
  defaultView?: "chart" | "table";
  className?: string;
};

/**
 * Shared container for every Recharts visualization (guide A6 & Step 3.3):
 * enforces a Chart / Table toggle on every chart so staff and screen-reader
 * users can always inspect exact tabular figures.
 */
export function ChartCard({
  title,
  description,
  formula,
  estimated = false,
  headerActions,
  chart,
  table,
  defaultView = "chart",
  className,
}: ChartCardProps) {
  const [view, setView] = useState<"chart" | "table">(defaultView);

  return (
    <section className={cn("bg-card rounded-lg border", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">{title}</h2>
            {formula ? <FormulaTooltip label={title} formula={formula} /> : null}
            {estimated ? <EstimatedBadge /> : null}
          </div>
          {description ? (
            <p className="text-muted-foreground text-xs">{description}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {headerActions}
          <div
            role="group"
            aria-label={`${title} view mode`}
            className="bg-muted inline-flex rounded-md p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={view === "chart"}
              onClick={() => setView("chart")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors",
                view === "chart"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <BarChart3 aria-hidden="true" className="h-3.5 w-3.5" />
              Chart
            </button>
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => setView("table")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors",
                view === "table"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Table2 aria-hidden="true" className="h-3.5 w-3.5" />
              Table
            </button>
          </div>
        </div>
      </div>

      <div className="p-4">{view === "chart" ? chart : table}</div>
    </section>
  );
}
