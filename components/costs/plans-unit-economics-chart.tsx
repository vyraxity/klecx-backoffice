"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard } from "@/components/costs/chart-card";
import { EmptyState, Money } from "@/components/shared";
import { COST_FORMULAS, labelForPlanInterval } from "@/lib/costs/labels";
import { CHART_PALETTE } from "@/lib/costs/palette";
import { formatMicroUsd } from "@/lib/format/money";
import type { KlecxUnitEconomicsRow } from "@/lib/schemas/klecx/costs";

export type PlansUnitEconomicsChartProps = {
  rows: readonly KlecxUnitEconomicsRow[];
};

const MICRO_PER_USD = 1_000_000;

/**
 * Recharts comparison of revenue per paying account vs mean & p95 estimated
 * provider cost per plan and billing interval, with a full Table view.
 */
export function PlansUnitEconomicsChart({
  rows,
}: PlansUnitEconomicsChartProps) {
  const activeRows = rows.filter(
    (r) => r.payingAccounts > 0 || r.activeAccounts > 0
  );

  const chartData = activeRows.map((r) => ({
    label: labelForPlanInterval(r.plan, r.interval),
    revenuePerAccountUsd: (r.revenuePerAccountMicroUsd ?? 0) / MICRO_PER_USD,
    meanCostUsd: (r.providerCostMeanMicroUsd ?? 0) / MICRO_PER_USD,
    p95CostUsd: (r.providerCostP95MicroUsd ?? 0) / MICRO_PER_USD,
    raw: r,
  }));

  const chart =
    activeRows.length === 0 ? (
      <EmptyState
        title="No plan usage in this range"
        description="No active or paying accounts recorded AI usage in the selected UTC range."
      />
    ) : (
      <div className="h-80 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 10, right: 16, left: 4, bottom: 8 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--border)"
              vertical={false}
            />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
            />
            <YAxis
              tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
              axisLine={false}
              width={56}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload?.raw as
                  | KlecxUnitEconomicsRow
                  | undefined;
                if (!row) return null;
                return (
                  <div className="bg-card text-card-foreground min-w-56 rounded-md border p-3 text-xs shadow-md">
                    <p className="mb-2 font-semibold">
                      {labelForPlanInterval(row.plan, row.interval)}
                    </p>
                    <dl className="space-y-1 tabular-nums">
                      <div className="flex justify-between gap-4">
                        <dt>Net rev / paying acct</dt>
                        <dd>
                          {row.revenuePerAccountMicroUsd !== null
                            ? formatMicroUsd(
                                BigInt(
                                  Math.round(row.revenuePerAccountMicroUsd)
                                )
                              )
                            : "—"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Mean cost / active (est.)</dt>
                        <dd>
                          {row.providerCostMeanMicroUsd !== null
                            ? formatMicroUsd(
                                BigInt(
                                  Math.round(row.providerCostMeanMicroUsd)
                                ),
                                { precision: "auto" }
                              )
                            : "—"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Median cost (est.)</dt>
                        <dd>
                          {row.providerCostMedianMicroUsd !== null
                            ? formatMicroUsd(
                                BigInt(
                                  Math.round(row.providerCostMedianMicroUsd)
                                ),
                                { precision: "auto" }
                              )
                            : "—"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>P95 cost (est.)</dt>
                        <dd>
                          {row.providerCostP95MicroUsd !== null
                            ? formatMicroUsd(
                                BigInt(Math.round(row.providerCostP95MicroUsd)),
                                { precision: "auto" }
                              )
                            : "—"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              }}
            />
            <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
            <Bar
              dataKey="revenuePerAccountUsd"
              name="Net rev / paying acct"
              fill={CHART_PALETTE[1]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="meanCostUsd"
              name="Mean provider cost (est.)"
              fill={CHART_PALETTE[0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="p95CostUsd"
              name="P95 provider cost (est.)"
              fill={CHART_PALETTE[4]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );

  const table = (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full border-collapse text-xs sm:text-sm">
        <caption className="sr-only">
          Per-plan revenue vs estimated provider cost distribution
        </caption>
        <thead className="text-muted-foreground bg-muted/40 border-b">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              Plan &amp; interval
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              Net rev / paying acct
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              Mean cost (est.)
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              Median cost (est.)
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              P95 cost (est.)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={`${r.plan}-${r.interval ?? "none"}`}
              className="hover:bg-muted/30 border-b tabular-nums last:border-0"
            >
              <td className="px-3 py-2 font-medium whitespace-nowrap">
                {labelForPlanInterval(r.plan, r.interval)}
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={
                    r.revenuePerAccountMicroUsd !== null
                      ? BigInt(Math.round(r.revenuePerAccountMicroUsd))
                      : null
                  }
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={
                    r.providerCostMeanMicroUsd !== null
                      ? BigInt(Math.round(r.providerCostMeanMicroUsd))
                      : null
                  }
                  precision="auto"
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={
                    r.providerCostMedianMicroUsd !== null
                      ? BigInt(Math.round(r.providerCostMedianMicroUsd))
                      : null
                  }
                  precision="auto"
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={
                    r.providerCostP95MicroUsd !== null
                      ? BigInt(Math.round(r.providerCostP95MicroUsd))
                      : null
                  }
                  precision="auto"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Revenue vs provider cost distribution per account"
      description="Compares net revenue per paying account (before payment fees) against mean and p95 estimated provider cost per active account."
      formula={`${COST_FORMULAS.marginPerAccount} ${COST_FORMULAS.costDistribution}`}
      estimated
      chart={chart}
      table={table}
    />
  );
}
