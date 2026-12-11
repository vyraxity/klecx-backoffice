"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard } from "@/components/costs/chart-card";
import { Credits, EmptyState, Money } from "@/components/shared";
import { COST_FORMULAS, labelForKind } from "@/lib/costs/labels";
import {
  CHART_REFERENCE_COLOR,
  colorForSeriesKey,
} from "@/lib/costs/palette";
import { formatCount, formatShortUtcDay } from "@/lib/costs/ranges";
import { formatMicroUsd } from "@/lib/format/money";
import type { KlecxCostTimeseries } from "@/lib/schemas/klecx/costs";

export type CostSummaryChartProps = {
  timeseries: KlecxCostTimeseries;
};

const MICRO_PER_USD = 1_000_000;

function formatUsdAxis(usd: number): string {
  if (Math.abs(usd) >= 1000) return `$${(usd / 1000).toFixed(1)}k`;
  if (Math.abs(usd) >= 10) return `$${usd.toFixed(0)}`;
  return `$${usd.toFixed(2)}`;
}

/**
 * Costs → Summary primary visualization (guide Step 3.3):
 * Stacked area chart of estimated daily provider cost by AI call kind,
 * overlaid with a line of daily realized value, plus a full Table view.
 */
export function CostSummaryChart({ timeseries }: CostSummaryChartProps) {
  // Order kinds by total provider cost descending across the range.
  const kindTotals = new Map<string, number>();
  for (const d of timeseries.days) {
    for (const [kind, metrics] of Object.entries(d.groups ?? {})) {
      kindTotals.set(
        kind,
        (kindTotals.get(kind) ?? 0) + metrics.providerCostMicroUsd
      );
    }
  }
  const kinds = [...kindTotals.entries()]
    .filter(([, total]) => total > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);

  const hasData = timeseries.days.some(
    (d) => d.providerCostMicroUsd > 0 || d.realizedValueMicroUsd > 0
  );

  const chartData = timeseries.days.map((d) => {
    const point: Record<string, string | number> = {
      day: d.day,
      dayLabel: formatShortUtcDay(d.day),
      realizedUsd: d.realizedValueMicroUsd / MICRO_PER_USD,
      totalCostUsd: d.providerCostMicroUsd / MICRO_PER_USD,
    };
    for (const k of kinds) {
      point[`kind_${k}`] =
        (d.groups?.[k]?.providerCostMicroUsd ?? 0) / MICRO_PER_USD;
    }
    return point;
  });

  const chart = !hasData ? (
    <EmptyState
      title="No cost data in this range"
      description="Run the Klecx cost rollup job or widen the UTC date range to see daily trends."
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
            tickFormatter={formatUsdAxis}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
            width={60}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const rawDay = String(payload[0]?.payload?.day ?? "");
              const dayObj = timeseries.days.find((x) => x.day === rawDay);
              if (!dayObj) return null;
              return (
                <div className="bg-card text-card-foreground min-w-52 rounded-md border p-3 text-xs shadow-md">
                  <p className="mb-2 font-semibold">{dayObj.day} (UTC)</p>
                  <dl className="space-y-1 tabular-nums">
                    {kinds.map((k, i) => {
                      const v = dayObj.groups?.[k]?.providerCostMicroUsd ?? 0;
                      if (v === 0) return null;
                      return (
                        <div
                          key={k}
                          className="flex items-center justify-between gap-4"
                        >
                          <dt className="flex items-center gap-1.5">
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: colorForSeriesKey(k, i) }}
                            />
                            {labelForKind(k)}
                          </dt>
                          <dd>
                            {formatMicroUsd(BigInt(Math.round(v)), {
                              precision: "auto",
                            })}
                          </dd>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between gap-4 border-t pt-1 font-medium">
                      <dt>Provider cost (est.)</dt>
                      <dd>
                        {formatMicroUsd(
                          BigInt(Math.round(dayObj.providerCostMicroUsd)),
                          { precision: "auto" }
                        )}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 font-medium">
                      <dt className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-0.5 w-3"
                          style={{ backgroundColor: CHART_REFERENCE_COLOR }}
                        />
                        Realized value
                      </dt>
                      <dd>
                        {formatMicroUsd(
                          BigInt(Math.round(dayObj.realizedValueMicroUsd)),
                          { precision: "auto" }
                        )}
                      </dd>
                    </div>
                    <div className="text-muted-foreground flex items-center justify-between gap-4">
                      <dt>Call margin (est.)</dt>
                      <dd>
                        {formatMicroUsd(
                          BigInt(Math.round(dayObj.marginMicroUsd)),
                          { precision: "auto", signed: true }
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>
              );
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }}
            iconType="circle"
          />
          {kinds.map((k, idx) => {
            const color = colorForSeriesKey(k, idx);
            return (
              <Area
                key={k}
                type="monotone"
                dataKey={`kind_${k}`}
                name={labelForKind(k)}
                stackId="providerCost"
                stroke={color}
                fill={color}
                fillOpacity={0.32}
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            );
          })}
          <Line
            type="monotone"
            dataKey="realizedUsd"
            name="Realized value"
            stroke={CHART_REFERENCE_COLOR}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );

  const table = (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-xs sm:text-sm">
        <caption className="sr-only">
          Daily estimated provider cost by kind and realized value (UTC)
        </caption>
        <thead className="text-muted-foreground bg-muted/40 border-b">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium whitespace-nowrap">
              Day (UTC)
            </th>
            {kinds.map((k) => (
              <th
                key={k}
                scope="col"
                className="px-3 py-2 text-end font-medium whitespace-nowrap"
              >
                {labelForKind(k)}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-end font-medium whitespace-nowrap">
              Provider cost (est.)
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium whitespace-nowrap">
              Realized value
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium whitespace-nowrap">
              Call margin (est.)
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium whitespace-nowrap">
              Calls
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium whitespace-nowrap">
              Credits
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
              {kinds.map((k) => (
                <td key={k} className="px-3 py-2 text-end whitespace-nowrap">
                  <Money
                    microUsd={BigInt(
                      Math.round(d.groups?.[k]?.providerCostMicroUsd ?? 0)
                    )}
                    precision="auto"
                  />
                </td>
              ))}
              <td className="px-3 py-2 text-end font-medium whitespace-nowrap">
                <Money
                  microUsd={BigInt(Math.round(d.providerCostMicroUsd))}
                  precision="auto"
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={BigInt(Math.round(d.realizedValueMicroUsd))}
                  precision="auto"
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={BigInt(Math.round(d.marginMicroUsd))}
                  precision="auto"
                  signed
                  colorize
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                {formatCount(d.calls)}
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Credits amount={d.creditsCharged} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Daily provider cost by kind vs realized value"
      description="Stacked areas show estimated AI provider cost per call kind; the solid line overlays realized credit value."
      formula={`${COST_FORMULAS.providerCost} ${COST_FORMULAS.realizedValue}`}
      estimated
      chart={chart}
      table={table}
    />
  );
}
