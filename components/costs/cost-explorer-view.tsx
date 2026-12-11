"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard } from "@/components/costs/chart-card";
import { FormulaTooltip } from "@/components/costs/formula-tooltip";
import { buildTableUrl } from "@/components/shared/data-table";
import { Credits, EmptyState, Money } from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
  COST_FORMULAS,
  EXPLORER_METRIC_DEFS,
  EXPLORER_METRICS,
  labelForGroupKey,
  totalTokensOf,
  type ExplorerMetric,
} from "@/lib/costs/labels";
import {
  sortBreakdownRows,
  type ExplorerSortKey,
} from "@/lib/costs/explorer";
import { colorForSeriesKey } from "@/lib/costs/palette";
import {
  formatAudioSeconds,
  formatCompactCount,
  formatCount,
  formatPercent,
  formatShortUtcDay,
  type ResolvedCostRange,
} from "@/lib/costs/ranges";
import { formatMicroUsd } from "@/lib/format/money";
import type {
  KlecxCostBreakdown,
  KlecxCostBreakdownBy,
  KlecxCostTimeseries,
} from "@/lib/schemas/klecx/costs";
import { cn } from "@/lib/utils";

const GROUP_OPTIONS: readonly { id: KlecxCostBreakdownBy; label: string }[] = [
  { id: "kind", label: "Call kind" },
  { id: "model", label: "Model" },
  { id: "plan", label: "Payer plan" },
];

export type CostExplorerViewProps = {
  range: ResolvedCostRange;
  by: KlecxCostBreakdownBy;
  metric: ExplorerMetric;
  sortKey: ExplorerSortKey;
  sortDir: "asc" | "desc";
  breakdown: KlecxCostBreakdown;
  timeseries: KlecxCostTimeseries;
  onNavigate?: (url: string) => void;
};

function formatMetricValue(metric: ExplorerMetric, raw: number): string {
  const def = EXPLORER_METRIC_DEFS[metric];
  if (def.unit === "microUsd") {
    return formatMicroUsd(BigInt(Math.round(raw)), {
      precision: "auto",
      signed: metric === "margin",
    });
  }
  if (def.unit === "seconds") return formatAudioSeconds(raw);
  return formatCount(raw);
}

function formatMetricAxis(metric: ExplorerMetric, scaled: number): string {
  const def = EXPLORER_METRIC_DEFS[metric];
  if (def.unit === "microUsd") {
    const abs = Math.abs(scaled);
    const sign = scaled < 0 ? "-" : "";
    if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
    if (abs >= 10) return `${sign}$${abs.toFixed(0)}`;
    return `${sign}$${abs.toFixed(2)}`;
  }
  if (def.unit === "seconds") return formatAudioSeconds(scaled);
  return formatCompactCount(scaled);
}

/**
 * Costs → Explorer interactive workspace (guide Step 3.3):
 * Group by kind / model / plan, switch metric, view Recharts trend + Table view,
 * sort breakdown table columns, and export formula-safe CSV.
 */
export function CostExplorerView({
  range,
  by,
  metric,
  sortKey,
  sortDir,
  breakdown,
  timeseries,
  onNavigate,
}: CostExplorerViewProps) {
  const router = useRouter();
  const pathname = usePathname() || "/costs/explorer";
  const searchParams = useSearchParams();
  const paramsString = searchParams?.toString() ?? "";

  const metricDef = EXPLORER_METRIC_DEFS[metric];
  const isMoneyMetric = metricDef.unit === "microUsd";
  const scaleFactor = isMoneyMetric ? 1_000_000 : 1;

  function navigate(updates: Record<string, string | null>) {
    const url = buildTableUrl(pathname, paramsString, updates);
    if (onNavigate) onNavigate(url);
    else router.push(url);
  }

  function handleSort(key: ExplorerSortKey) {
    const nextDir = sortKey === key && sortDir === "desc" ? "asc" : "desc";
    navigate({ sort: key, dir: nextDir });
  }

  const sortedRows = sortBreakdownRows(breakdown.rows, sortKey, sortDir);
  const seriesKeys = breakdown.rows.map((r) => r.key);
  const chartData = timeseries.days.map((d) => {
    const point: Record<string, string | number> = {
      day: d.day,
      dayLabel: formatShortUtcDay(d.day),
    };
    for (const k of seriesKeys) {
      const m = d.groups?.[k];
      const raw = m ? metricDef.extract(m) : 0;
      point[`grp_${k}`] = raw / scaleFactor;
    }
    return point;
  });

  const exportParams = new URLSearchParams({
    from: range.from,
    to: range.to,
    by,
    sort: sortKey,
    dir: sortDir,
  });
  const exportHref = `/api/costs/export?${exportParams.toString()}`;

  const chart =
    seriesKeys.length === 0 ? (
      <EmptyState
        title="No breakdown data in this range"
        description="Try widening the UTC date range or choosing another grouping."
      />
    ) : (
      <div className="h-80 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--border)"
              vertical={false}
            />
            <XAxis
              dataKey="dayLabel"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              minTickGap={24}
            />
            <YAxis
              tickFormatter={(v) => formatMetricAxis(metric, Number(v))}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
              axisLine={false}
              width={64}
            />
            {metric === "margin" ? (
              <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
            ) : null}
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const rawDay = String(payload[0]?.payload?.day ?? "");
                const dayObj = timeseries.days.find((x) => x.day === rawDay);
                if (!dayObj) return null;
                return (
                  <div className="bg-card text-card-foreground min-w-52 rounded-md border p-3 text-xs shadow-md">
                    <p className="mb-2 font-semibold">
                      {dayObj.day} (UTC) — {metricDef.label}
                    </p>
                    <dl className="space-y-1 tabular-nums">
                      {seriesKeys.map((k, idx) => {
                        const m = dayObj.groups?.[k];
                        const raw = m ? metricDef.extract(m) : 0;
                        if (raw === 0) return null;
                        return (
                          <div
                            key={k}
                            className="flex items-center justify-between gap-4"
                          >
                            <dt className="flex items-center gap-1.5">
                              <span
                                className="inline-block h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: colorForSeriesKey(k, idx),
                                }}
                              />
                              {labelForGroupKey(by, k)}
                            </dt>
                            <dd>{formatMetricValue(metric, raw)}</dd>
                          </div>
                        );
                      })}
                      <div className="flex items-center justify-between gap-4 border-t pt-1 font-medium">
                        <dt>Total</dt>
                        <dd>
                          {formatMetricValue(metric, metricDef.extract(dayObj))}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              }}
            />
            <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
            {seriesKeys.map((k, idx) => {
              const color = colorForSeriesKey(k, idx);
              return metric === "margin" ? (
                <Line
                  key={k}
                  type="monotone"
                  dataKey={`grp_${k}`}
                  name={labelForGroupKey(by, k)}
                  stroke={color}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ) : (
                <Bar
                  key={k}
                  dataKey={`grp_${k}`}
                  name={labelForGroupKey(by, k)}
                  stackId="explorer"
                  fill={color}
                  isAnimationActive={false}
                />
              );
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    );

  const chartTable = (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-xs sm:text-sm">
        <caption className="sr-only">
          Daily {metricDef.label} grouped by {by} (UTC)
        </caption>
        <thead className="text-muted-foreground bg-muted/40 border-b">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium whitespace-nowrap">
              Day (UTC)
            </th>
            {seriesKeys.map((k) => (
              <th
                key={k}
                scope="col"
                className="px-3 py-2 text-end font-medium whitespace-nowrap"
              >
                {labelForGroupKey(by, k)}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-end font-medium whitespace-nowrap">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {timeseries.days.map((d) => (
            <tr
              key={d.day}
              className="hover:bg-muted/30 border-b tabular-nums last:border-0"
            >
              <td className="px-3 py-2 font-mono whitespace-nowrap">{d.day}</td>
              {seriesKeys.map((k) => {
                const raw = d.groups?.[k] ? metricDef.extract(d.groups[k]!) : 0;
                return (
                  <td key={k} className="px-3 py-2 text-end whitespace-nowrap">
                    {formatMetricValue(metric, raw)}
                  </td>
                );
              })}
              <td className="px-3 py-2 text-end font-medium whitespace-nowrap">
                {formatMetricValue(metric, metricDef.extract(d))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const columns: {
    key: ExplorerSortKey;
    label: string;
    align?: "left" | "right";
    formula?: string;
  }[] = [
    {
      key: "key",
      label: by === "kind" ? "Call kind" : by === "model" ? "Model" : "Payer plan",
      align: "left",
    },
    { key: "calls", label: "Calls", align: "right" },
    {
      key: "providerCost",
      label: "Provider cost (est.)",
      align: "right",
      formula: COST_FORMULAS.providerCost,
    },
    { key: "costShare", label: "Cost share", align: "right" },
    {
      key: "credits",
      label: "Credits",
      align: "right",
      formula: COST_FORMULAS.creditsUsed,
    },
    {
      key: "realizedValue",
      label: "Realized value",
      align: "right",
      formula: COST_FORMULAS.realizedValue,
    },
    {
      key: "margin",
      label: "Call margin (est.)",
      align: "right",
      formula: COST_FORMULAS.callMargin,
    },
    { key: "marginPct", label: "Margin %", align: "right" },
    {
      key: "avgCostPerCall",
      label: "Avg / call (est.)",
      align: "right",
      formula: COST_FORMULAS.avgCostPerCall,
    },
    {
      key: "costPer1kOutput",
      label: "Cost / 1k out (est.)",
      align: "right",
      formula: COST_FORMULAS.costPer1kOutputTokens,
    },
    { key: "tokens", label: "Tokens", align: "right" },
    { key: "searches", label: "Searches", align: "right" },
    { key: "audioSeconds", label: "Audio", align: "right" },
  ];

  return (
    <div className="space-y-6">
      {/* Controls bar */}
      <div className="bg-card flex flex-wrap items-center justify-between gap-4 rounded-lg border p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-xs font-medium">
              Group by
            </span>
            <div
              role="group"
              aria-label="Group breakdown by"
              className="flex items-center gap-1"
            >
              {GROUP_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="sm"
                  variant={by === opt.id ? "default" : "outline"}
                  aria-pressed={by === opt.id}
                  onClick={() => navigate({ by: opt.id })}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="explorer-metric"
              className="text-muted-foreground text-xs font-medium"
            >
              Metric
            </label>
            <select
              id="explorer-metric"
              value={metric}
              onChange={(e) => navigate({ metric: e.target.value })}
              className="bg-card h-9 rounded-md border px-2.5 text-sm"
            >
              {EXPLORER_METRICS.map((m) => (
                <option key={m} value={m}>
                  {EXPLORER_METRIC_DEFS[m].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <a
          href={exportHref}
          className="bg-card hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
        >
          <Download aria-hidden="true" className="h-4 w-4" />
          Export CSV
        </a>
      </div>

      {/* Primary chart + table toggle */}
      <ChartCard
        title={`${metricDef.label} by ${by} over time`}
        description={`Daily UTC breakdown grouped by ${by}. Switch to Table view to inspect exact daily values.`}
        formula={metricDef.formula}
        estimated={metricDef.estimated}
        chart={chart}
        table={chartTable}
      />

      {/* Sortable breakdown table */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Breakdown by {by} ({sortedRows.length}{" "}
            {sortedRows.length === 1 ? "group" : "groups"})
          </h2>
          <span className="text-muted-foreground text-xs">
            Click any column header to sort
          </span>
        </div>

        {sortedRows.length === 0 ? (
          <EmptyState
            title="No rows in this range"
            description="No AI cost records were rolled up in the selected UTC period."
          />
        ) : (
          <div className="bg-card overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">
                Sortable cost breakdown grouped by {by}
              </caption>
              <thead className="text-muted-foreground bg-muted/40 border-b">
                <tr>
                  {columns.map((col) => {
                    const active = sortKey === col.key;
                    const ariaSort = active
                      ? sortDir === "asc"
                        ? "ascending"
                        : "descending"
                      : "none";
                    return (
                      <th
                        key={col.key}
                        scope="col"
                        aria-sort={ariaSort}
                        className={cn(
                          "px-3 py-2.5 text-xs font-medium tracking-wide whitespace-nowrap",
                          col.align === "right" ? "text-end" : "text-start"
                        )}
                      >
                        <div
                          className={cn(
                            "inline-flex items-center gap-1",
                            col.align === "right" && "justify-end"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => handleSort(col.key)}
                            className="hover:text-foreground inline-flex items-center gap-1 font-medium transition-colors"
                          >
                            <span>{col.label}</span>
                            {active ? (
                              sortDir === "asc" ? (
                                <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                              ) : (
                                <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                              )
                            ) : (
                              <ArrowUpDown
                                aria-hidden="true"
                                className="h-3.5 w-3.5 opacity-50"
                              />
                            )}
                          </button>
                          {col.formula ? (
                            <FormulaTooltip
                              label={col.label}
                              formula={col.formula}
                            />
                          ) : null}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row, idx) => (
                  <tr
                    key={row.key}
                    className="hover:bg-muted/30 border-b tabular-nums last:border-0"
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: colorForSeriesKey(row.key, idx),
                          }}
                        />
                        <div className="min-w-0">
                          <div className="font-medium">
                            {labelForGroupKey(by, row.key)}
                          </div>
                          {labelForGroupKey(by, row.key) !== row.key ? (
                            <div className="text-muted-foreground font-mono text-xs">
                              {row.key}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      <div>{formatCount(row.calls)}</div>
                      {row.failedCalls > 0 ? (
                        <div className="text-muted-foreground text-xs">
                          {formatCount(row.failedCalls)} failed
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                      <Money
                        microUsd={BigInt(Math.round(row.providerCostMicroUsd))}
                        precision="auto"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {formatPercent(row.costSharePct)}
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      <Credits amount={row.creditsCharged} />
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      <Money
                        microUsd={BigInt(Math.round(row.realizedValueMicroUsd))}
                        precision="auto"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      <Money
                        microUsd={BigInt(Math.round(row.marginMicroUsd))}
                        precision="auto"
                        signed
                        colorize
                      />
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {formatPercent(row.marginPct)}
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      <Money
                        microUsd={
                          row.avgCostPerCallMicroUsd !== null
                            ? BigInt(Math.round(row.avgCostPerCallMicroUsd))
                            : null
                        }
                        precision="auto"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      <Money
                        microUsd={
                          row.costPer1kOutputTokensMicroUsd !== null
                            ? BigInt(
                                Math.round(row.costPer1kOutputTokensMicroUsd)
                              )
                            : null
                        }
                        precision="auto"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {formatCompactCount(totalTokensOf(row))}
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {formatCount(row.searches)}
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {row.audioSeconds > 0
                        ? formatAudioSeconds(row.audioSeconds)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-muted/30 border-t font-medium tabular-nums">
                <tr>
                  <td className="px-3 py-2.5">Total</td>
                  <td className="px-3 py-2.5 text-end">
                    {formatCount(breakdown.totals.calls)}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <Money
                      microUsd={BigInt(
                        Math.round(breakdown.totals.providerCostMicroUsd)
                      )}
                      precision="auto"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-end">100.0%</td>
                  <td className="px-3 py-2.5 text-end">
                    <Credits amount={breakdown.totals.creditsCharged} />
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <Money
                      microUsd={BigInt(
                        Math.round(breakdown.totals.realizedValueMicroUsd)
                      )}
                      precision="auto"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <Money
                      microUsd={BigInt(
                        Math.round(breakdown.totals.marginMicroUsd)
                      )}
                      precision="auto"
                      signed
                      colorize
                    />
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    {formatPercent(breakdown.totals.marginPct)}
                  </td>
                  <td className="px-3 py-2.5 text-end">—</td>
                  <td className="px-3 py-2.5 text-end">—</td>
                  <td className="px-3 py-2.5 text-end">
                    {formatCompactCount(totalTokensOf(breakdown.totals))}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    {formatCount(breakdown.totals.searches)}
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    {breakdown.totals.audioSeconds > 0
                      ? formatAudioSeconds(breakdown.totals.audioSeconds)
                      : "—"}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
