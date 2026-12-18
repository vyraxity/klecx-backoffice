"use client";

import Link from "next/link";
import {
  Bar,
  BarChart,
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
import { EmptyState, Money } from "@/components/shared";
import { labelForModel } from "@/lib/costs/labels";
import {
  CHART_PALETTE,
  CHART_REFERENCE_COLOR,
  colorForSeriesKey,
} from "@/lib/costs/palette";
import {
  formatCount,
  formatPercent,
  formatShortUtcDay,
} from "@/lib/costs/ranges";
import { formatLatencyMs, usdToMicroUsd } from "@/lib/metrics/labels";
import type { KlecxMetrics } from "@/lib/schemas/klecx/metrics";

function formatUsdAxis(usd: number): string {
  if (Math.abs(usd) >= 1000) return `$${(usd / 1000).toFixed(1)}k`;
  if (Math.abs(usd) >= 10) return `$${usd.toFixed(0)}`;
  return `$${usd.toFixed(2)}`;
}

function formatMsAxis(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

const TOOLTIP_STYLE = {
  backgroundColor: "var(--card)",
  borderColor: "var(--border)",
  borderRadius: "0.5rem",
  fontSize: "12px",
};

// ── Daily AI calls (completed / failed / cancelled) ─────────────────────────

export function DailyCallsChart({
  daily,
}: {
  daily: KlecxMetrics["daily"];
}) {
  const hasData = daily.some((d) => d.total > 0);
  const data = daily.map((d) => ({
    ...d,
    dayLabel: formatShortUtcDay(d.day),
  }));

  const chart = !hasData ? (
    <EmptyState
      title="No AI calls in this range"
      description="Widen the UTC date range to inspect daily call volume."
    />
  ) : (
    <div className="h-72 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="dayLabel" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar
            dataKey="completed"
            name="Completed"
            stackId="calls"
            fill={CHART_PALETTE[1]}
          />
          <Bar
            dataKey="failed"
            name="Failed"
            stackId="calls"
            fill={CHART_PALETTE[5]}
          />
          <Bar
            dataKey="cancelled"
            name="Cancelled"
            stackId="calls"
            fill={CHART_PALETTE[2]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const table = !hasData ? (
    <EmptyState title="No AI calls in this range" />
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="py-2 pr-3 font-medium">UTC day</th>
            <th className="px-3 py-2 text-right font-medium">Total</th>
            <th className="px-3 py-2 text-right font-medium">Completed</th>
            <th className="px-3 py-2 text-right font-medium">Failed</th>
            <th className="pl-3 py-2 text-right font-medium">Cancelled</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {daily.map((d) => (
            <tr key={d.day}>
              <td className="py-1.5 pr-3 font-mono">{d.day}</td>
              <td className="px-3 py-1.5 text-right">{formatCount(d.total)}</td>
              <td className="px-3 py-1.5 text-right">
                {formatCount(d.completed)}
              </td>
              <td className="px-3 py-1.5 text-right">
                {formatCount(d.failed)}
              </td>
              <td className="pl-3 py-1.5 text-right">
                {formatCount(d.cancelled)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="AI calls per day"
      description="Completed, failed, and cancelled AI calls by UTC day."
      chart={chart}
      table={table}
    />
  );
}

// ── Daily provider cost vs gross revenue ────────────────────────────────────

export function DailyCostRevenueChart({
  daily,
  costsHref,
}: {
  daily: KlecxMetrics["daily"];
  costsHref?: string;
}) {
  const hasData = daily.some((d) => d.providerUsd > 0 || d.revenueUsd > 0);
  const data = daily.map((d) => ({
    ...d,
    dayLabel: formatShortUtcDay(d.day),
  }));

  const chart = !hasData ? (
    <EmptyState
      title="No cost or revenue data in this range"
      description="Widen the UTC date range to compare daily provider cost against gross revenue."
    />
  ) : (
    <div className="h-72 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="dayLabel" tick={{ fontSize: 11 }} />
          <YAxis tickFormatter={formatUsdAxis} tick={{ fontSize: 11 }} />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(val) =>
              typeof val === "number" ? `$${val.toFixed(4)}` : String(val ?? "")
            }
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar
            dataKey="providerUsd"
            name="Provider cost (USD)"
            fill={CHART_PALETTE[0]}
          />
          <Line
            type="monotone"
            dataKey="revenueUsd"
            name="Gross revenue (USD)"
            stroke={CHART_REFERENCE_COLOR}
            strokeWidth={2}
            dot={{ r: 2 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );

  const table = !hasData ? (
    <EmptyState title="No cost or revenue data in this range" />
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="py-2 pr-3 font-medium">UTC day</th>
            <th className="px-3 py-2 text-right font-medium">Provider cost</th>
            <th className="pl-3 py-2 text-right font-medium">
              Gross revenue (incl. tax)
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {daily.map((d) => (
            <tr key={d.day}>
              <td className="py-1.5 pr-3 font-mono">{d.day}</td>
              <td className="px-3 py-1.5 text-right">
                <Money microUsd={usdToMicroUsd(d.providerUsd)} precision="auto" />
              </td>
              <td className="pl-3 py-1.5 text-right">
                <Money microUsd={usdToMicroUsd(d.revenueUsd)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Provider cost vs gross revenue"
      description="Daily estimated AI provider cost compared against gross paid revenue (including tax). Open Costs for ex-tax net revenue."
      estimated
      headerActions={
        costsHref ? (
          <Link
            href={costsHref}
            className="text-primary text-xs font-medium hover:underline"
          >
            Open in Costs →
          </Link>
        ) : null
      }
      chart={chart}
      table={table}
    />
  );
}

// ── Latency by model (TTFT & total p50 / p95) ───────────────────────────────

export function LatencyByModelChart({
  latencyMs,
}: {
  latencyMs: KlecxMetrics["latencyMs"];
}) {
  const rows = Object.entries(latencyMs)
    .map(([model, stats]) => ({
      model,
      label: labelForModel(model),
      count: stats.count,
      firstTokenP50: stats.firstTokenP50 ?? 0,
      firstTokenP95: stats.firstTokenP95 ?? 0,
      totalP50: stats.totalP50 ?? 0,
      totalP95: stats.totalP95 ?? 0,
      raw: stats,
    }))
    .sort((a, b) => b.count - a.count);

  const hasData = rows.length > 0;

  const chart = !hasData ? (
    <EmptyState
      title="No latency samples in this range"
      description="Completed AI calls with latency timings will appear here by model."
    />
  ) : (
    <div className="h-72 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis tickFormatter={formatMsAxis} tick={{ fontSize: 11 }} />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(val) =>
              typeof val === "number" ? formatLatencyMs(val) : String(val ?? "")
            }
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar
            dataKey="firstTokenP50"
            name="First token p50"
            fill={CHART_PALETTE[0]}
          />
          <Bar
            dataKey="firstTokenP95"
            name="First token p95"
            fill={CHART_PALETTE[3]}
          />
          <Bar dataKey="totalP50" name="Total p50" fill={CHART_PALETTE[1]} />
          <Bar dataKey="totalP95" name="Total p95" fill={CHART_PALETTE[2]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const table = !hasData ? (
    <EmptyState title="No latency samples in this range" />
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="py-2 pr-3 font-medium">Model</th>
            <th className="px-3 py-2 text-right font-medium">Samples</th>
            <th className="px-3 py-2 text-right font-medium">TTFT p50</th>
            <th className="px-3 py-2 text-right font-medium">TTFT p95</th>
            <th className="px-3 py-2 text-right font-medium">Total p50</th>
            <th className="pl-3 py-2 text-right font-medium">Total p95</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.model}>
              <td className="py-1.5 pr-3 font-medium">{r.label}</td>
              <td className="px-3 py-1.5 text-right">{formatCount(r.count)}</td>
              <td className="px-3 py-1.5 text-right">
                {formatLatencyMs(r.raw.firstTokenP50)}
              </td>
              <td className="px-3 py-1.5 text-right">
                {formatLatencyMs(r.raw.firstTokenP95)}
              </td>
              <td className="px-3 py-1.5 text-right">
                {formatLatencyMs(r.raw.totalP50)}
              </td>
              <td className="pl-3 py-1.5 text-right">
                {formatLatencyMs(r.raw.totalP95)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Latency by model"
      description="Time-to-first-token (TTFT) and total duration percentiles per model."
      chart={chart}
      table={table}
    />
  );
}

// ── Web searches by day ─────────────────────────────────────────────────────

export function SearchesByDayChart({
  byDay,
}: {
  byDay: KlecxMetrics["searches"]["byDay"];
}) {
  const rows = Object.entries(byDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, executed]) => ({
      day,
      dayLabel: formatShortUtcDay(day),
      executed,
    }));

  const hasData = rows.length > 0;

  const chart = !hasData ? (
    <EmptyState
      title="No web searches in this range"
      description="Executed Google Search grounding requests will appear here by UTC day."
    />
  ) : (
    <div className="h-60 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="dayLabel" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Bar
            dataKey="executed"
            name="Search requests"
            fill={colorForSeriesKey("search")}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const table = !hasData ? (
    <EmptyState title="No web searches in this range" />
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="py-2 pr-3 font-medium">UTC day</th>
            <th className="pl-3 py-2 text-right font-medium">
              Search requests
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.day}>
              <td className="py-1.5 pr-3 font-mono">{r.day}</td>
              <td className="pl-3 py-1.5 text-right">
                {formatCount(r.executed)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Web searches per day"
      description="Executed search-grounded requests by UTC day."
      chart={chart}
      table={table}
    />
  );
}

// ── Ask depth distribution ──────────────────────────────────────────────────

export function AskDepthChart({
  depthDistribution,
}: {
  depthDistribution: KlecxMetrics["asks"]["depthDistribution"];
}) {
  const rows = Object.entries(depthDistribution).map(([bucket, workspaces]) => ({
    bucket,
    workspaces,
  }));
  const hasData = rows.some((r) => r.workspaces > 0);

  const chart = !hasData ? (
    <EmptyState
      title="No Ask sessions in this range"
      description="Workspaces with Ask calls will appear grouped by call depth."
    />
  ) : (
    <div className="h-60 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Bar
            dataKey="workspaces"
            name="Workspaces"
            fill={CHART_PALETTE[3]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const table = !hasData ? (
    <EmptyState title="No Ask sessions in this range" />
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="py-2 pr-3 font-medium">Asks per workspace</th>
            <th className="pl-3 py-2 text-right font-medium">Workspaces</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.bucket}>
              <td className="py-1.5 pr-3 font-medium">{r.bucket}</td>
              <td className="pl-3 py-1.5 text-right">
                {formatCount(r.workspaces)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Ask depth distribution"
      description="Number of workspaces by Ask call count in the selected range."
      chart={chart}
      table={table}
    />
  );
}

// ── Sign-up funnel ──────────────────────────────────────────────────────────

export function SignupFunnelChart({
  funnel,
}: {
  funnel: KlecxMetrics["funnel"];
}) {
  const steps = [
    { key: "signups", label: "Signed up", count: funnel.signups },
    { key: "verified", label: "Email verified", count: funnel.verified },
    {
      key: "firstGeneration",
      label: "First AI call",
      count: funnel.firstGeneration,
    },
    { key: "paid", label: "Paid", count: funnel.paid },
  ];

  const hasData = steps.some((s) => s.count > 0);
  const topCount = funnel.signups;

  const chart = !hasData ? (
    <EmptyState
      title="No sign-ups in this range"
      description="New accounts and their activation milestones will appear here."
    />
  ) : (
    <div className="h-60 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={steps}
          layout="vertical"
          margin={{ top: 8, right: 24, left: 20, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
          <YAxis
            type="category"
            dataKey="label"
            width={96}
            tick={{ fontSize: 11 }}
          />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          <Bar dataKey="count" name="Accounts" fill={CHART_PALETTE[0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  const table = (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted-foreground border-b">
          <tr>
            <th className="py-2 pr-3 font-medium">Stage</th>
            <th className="px-3 py-2 text-right font-medium">Accounts</th>
            <th className="pl-3 py-2 text-right font-medium">
              Share of sign-ups
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {steps.map((s) => (
            <tr key={s.key}>
              <td className="py-1.5 pr-3 font-medium">{s.label}</td>
              <td className="px-3 py-1.5 text-right">{formatCount(s.count)}</td>
              <td className="pl-3 py-1.5 text-right">
                {topCount > 0 ? formatPercent(s.count / topCount) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard
      title="Sign-up funnel"
      description="Accounts created in this range and how far they progressed."
      chart={chart}
      table={table}
    />
  );
}
