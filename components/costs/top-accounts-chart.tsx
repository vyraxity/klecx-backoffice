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
import type { KlecxTopAccountRow } from "@/lib/schemas/klecx/costs";

export type TopAccountsChartProps = {
  accounts: readonly KlecxTopAccountRow[];
  hasPii: boolean;
};

const MICRO_PER_USD = 1_000_000;

function shortLabel(row: KlecxTopAccountRow, index: number, hasPii: boolean): string {
  if (hasPii && row.email) {
    return row.email.length > 24 ? `${row.email.slice(0, 21)}…` : row.email;
  }
  const id = row.userId ?? row.billedAccountId;
  return `#${index + 1} ${id.length > 14 ? `${id.slice(0, 12)}…` : id}`;
}

/**
 * Recharts horizontal bar chart of the top 10 accounts by estimated provider
 * cost vs realized value, with a Table view toggle (guide A6 & Step 3.3).
 */
export function TopAccountsChart({ accounts, hasPii }: TopAccountsChartProps) {
  const top10 = accounts.slice(0, 10);

  const chartData = top10.map((a, idx) => ({
    label: shortLabel(a, idx, hasPii),
    providerCostUsd: a.providerCostMicroUsd / MICRO_PER_USD,
    realizedValueUsd: a.realizedValueMicroUsd / MICRO_PER_USD,
    raw: a,
  }));

  const chart =
    top10.length === 0 ? (
      <EmptyState
        title="No account usage in this range"
        description="No billed accounts recorded AI usage in the selected UTC range."
      />
    ) : (
      <div className="h-80 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 8, right: 20, left: 16, bottom: 8 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--border)"
              horizontal={false}
            />
            <XAxis
              type="number"
              tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={150}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload?.raw as
                  | KlecxTopAccountRow
                  | undefined;
                if (!row) return null;
                return (
                  <div className="bg-card text-card-foreground min-w-52 rounded-md border p-3 text-xs shadow-md">
                    <p className="mb-1 font-semibold">
                      {hasPii && row.email
                        ? row.email
                        : (row.userId ?? row.billedAccountId)}
                    </p>
                    <p className="text-muted-foreground mb-2">
                      {labelForPlanInterval(row.plan, row.interval)}
                    </p>
                    <dl className="space-y-1 tabular-nums">
                      <div className="flex justify-between gap-4">
                        <dt>Provider cost (est.)</dt>
                        <dd>
                          {formatMicroUsd(
                            BigInt(Math.round(row.providerCostMicroUsd)),
                            { precision: "auto" }
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Realized value</dt>
                        <dd>
                          {formatMicroUsd(
                            BigInt(Math.round(row.realizedValueMicroUsd)),
                            { precision: "auto" }
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt>Call margin (est.)</dt>
                        <dd>
                          {formatMicroUsd(
                            BigInt(Math.round(row.marginMicroUsd)),
                            { precision: "auto", signed: true }
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              }}
            />
            <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
            <Bar
              dataKey="providerCostUsd"
              name="Provider cost (est.)"
              fill={CHART_PALETTE[0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="realizedValueUsd"
              name="Realized value"
              fill={CHART_PALETTE[1]}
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
          Top 10 accounts by estimated provider cost vs realized value
        </caption>
        <thead className="text-muted-foreground bg-muted/40 border-b">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              Account
            </th>
            <th scope="col" className="px-3 py-2 text-start font-medium">
              Plan
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              Provider cost (est.)
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              Realized value
            </th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              Call margin (est.)
            </th>
          </tr>
        </thead>
        <tbody>
          {top10.map((a, idx) => (
            <tr
              key={a.billedAccountId}
              className="hover:bg-muted/30 border-b tabular-nums last:border-0"
            >
              <td className="px-3 py-2 whitespace-nowrap">
                {shortLabel(a, idx, hasPii)}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                {labelForPlanInterval(a.plan, a.interval)}
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={BigInt(Math.round(a.providerCostMicroUsd))}
                  precision="auto"
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={BigInt(Math.round(a.realizedValueMicroUsd))}
                  precision="auto"
                />
              </td>
              <td className="px-3 py-2 text-end whitespace-nowrap">
                <Money
                  microUsd={BigInt(Math.round(a.marginMicroUsd))}
                  precision="auto"
                  signed
                  colorize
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
      title="Top 10 accounts: provider cost vs realized value"
      description="Quick comparison of the highest-cost accounts against the realized value of the credits they consumed."
      formula={`${COST_FORMULAS.providerCost} ${COST_FORMULAS.realizedValue}`}
      estimated
      chart={chart}
      table={table}
    />
  );
}
