import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { KpiCard } from "@/components/costs/kpi-card";
import {
  Credits,
  DateTime,
  EmptyState,
  KeyValue,
  Money,
  StatusBadge,
} from "@/components/shared";
import {
  AskDepthChart,
  DailyCallsChart,
  DailyCostRevenueChart,
  LatencyByModelChart,
  SearchesByDayChart,
  SignupFunnelChart,
} from "@/components/metrics/metrics-charts";
import { LimitHitsFilters } from "@/components/metrics/limit-hits-filters";
import { labelForKind, labelForPlan } from "@/lib/costs/labels";
import {
  formatAudioSeconds,
  formatCount,
  formatPercent,
  type ResolvedCostRange,
} from "@/lib/costs/ranges";
import {
  LIMIT_KIND_DESCRIPTIONS,
  labelForFailureCategory,
  labelForLimitKind,
  usdToMicroUsd,
} from "@/lib/metrics/labels";
import { costsHrefForRange } from "@/lib/metrics/ranges";
import type {
  KlecxLimitHits,
  KlecxMetrics,
  LimitKind,
} from "@/lib/schemas/klecx/metrics";

export type MetricsDashboardProps = {
  range: ResolvedCostRange;
  metrics: KlecxMetrics;
  limitHits: KlecxLimitHits;
  filters: {
    kind?: LimitKind;
    userId?: string;
    cursor?: string;
  };
  permissions: {
    canReadCosts: boolean;
    canReadUsers: boolean;
    canReadBilling: boolean;
  };
};

function buildMetricsPageHref(
  range: ResolvedCostRange,
  params: { kind?: string; userId?: string; cursor?: string }
): string {
  const qs = new URLSearchParams();
  if (range.preset === "custom") {
    qs.set("from", range.from);
    qs.set("to", range.to);
  } else {
    qs.set("preset", range.preset);
  }
  if (params.kind) qs.set("kind", params.kind);
  if (params.userId) qs.set("userId", params.userId);
  if (params.cursor) qs.set("cursor", params.cursor);
  return `/operations/metrics?${qs.toString()}`;
}

function PersonCell({
  userId,
  userEmail,
  userName,
  canReadUsers,
}: {
  userId: string;
  userEmail: string | null;
  userName: string | null;
  canReadUsers: boolean;
}) {
  const primary = userName || userEmail || userId;
  const secondary = userName ? (userEmail ?? userId) : userId;

  return (
    <div className="min-w-0">
      {canReadUsers ? (
        <Link
          href={`/people/${encodeURIComponent(userId)}`}
          className="text-primary font-medium hover:underline"
        >
          {primary}
        </Link>
      ) : (
        <span className="font-medium">{primary}</span>
      )}
      {secondary && secondary !== primary ? (
        <div className="text-muted-foreground truncate font-mono text-[11px]">
          {secondary}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Operations → Metrics dashboard (guide Step 6.2).
 *
 * Every field of `GET /api/v1/admin/metrics` is rendered as a chart (with
 * accessible table view) or table, alongside the per-person plan-limit hits
 * view (`GET /api/v1/admin/limit-hits`). Cost numbers link to the Phase 3
 * Costs pages, which remain the source of truth for ex-tax net revenue and P&L.
 */
export function MetricsDashboard({
  range,
  metrics,
  limitHits,
  filters,
  permissions,
}: MetricsDashboardProps) {
  const costsSummaryHref = permissions.canReadCosts
    ? costsHrefForRange("/costs", range)
    : undefined;
  const costsExplorerHref = permissions.canReadCosts
    ? costsHrefForRange("/costs/explorer", range, { by: "kind" })
    : undefined;
  const costsPlansHref = permissions.canReadCosts
    ? costsHrefForRange("/costs/plans", range)
    : undefined;

  const byKindRows = Object.entries(metrics.generations.byKind)
    .map(([kind, stats]) => ({ kind, ...stats }))
    .sort((a, b) => b.total - a.total);

  const failureRows = Object.entries(metrics.generations.failuresByCategory)
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  const planRows = Object.entries(metrics.plans)
    .map(([plan, stats]) => ({ plan, ...stats }))
    .sort((a, b) => b.revenueUsd - a.revenueUsd || b.providerUsd - a.providerUsd);

  const limitKindSummaryRows = Object.entries(metrics.limitHits)
    .map(([kind, stats]) => ({ kind, ...stats }))
    .sort((a, b) => b.hits - a.hits);

  const totalVoiceUsd =
    metrics.voice.transcriptionUsd + metrics.voice.readAloudUsd;

  const searchMtd = metrics.searches.monthToDate;
  const searchUsedPct =
    searchMtd.freeRequests > 0
      ? Math.min(100, (searchMtd.requests / searchMtd.freeRequests) * 100)
      : 100;

  return (
    <div className="space-y-8">
      {/* ── Top KPI strip ─────────────────────────────────────────────────── */}
      <section aria-label="Headline metrics" className="space-y-3">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard
            label="AI calls"
            formula="Total AI generation calls recorded in the selected UTC date range."
            value={formatCount(metrics.generations.total)}
            subtext={
              <span>
                {formatCount(metrics.generations.completed)} completed ·{" "}
                {formatCount(metrics.generations.failed)} failed
              </span>
            }
          />
          <KpiCard
            label="Success rate"
            formula="Completed AI calls divided by total AI calls in the selected UTC range."
            value={
              metrics.generations.successRate === null
                ? "n/a"
                : formatPercent(metrics.generations.successRate)
            }
            subtext={
              <span>
                {formatCount(metrics.generations.failed)} failed calls
              </span>
            }
          />
          <KpiCard
            label="AI provider cost"
            formula="Estimated AI provider spend across calls in this range. Open Costs for full breakdown and P&L."
            estimated
            value={
              <Money
                microUsd={usdToMicroUsd(metrics.cost.providerUsd)}
                precision="auto"
              />
            }
            subtext={
              costsSummaryHref ? (
                <Link
                  href={costsSummaryHref}
                  className="text-primary inline-flex items-center gap-0.5 hover:underline"
                >
                  Open Costs summary
                  <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                </Link>
              ) : (
                "Estimated provider spend"
              )
            }
          />
          <KpiCard
            label="Gross revenue"
            formula="Gross paid revenue (including tax) recorded on payments in this range. Use Costs for ex-tax net revenue and P&L."
            value={<Money microUsd={usdToMicroUsd(metrics.cost.revenueUsd)} />}
            subtext={
              costsSummaryHref ? (
                <Link
                  href={costsSummaryHref}
                  className="text-primary inline-flex items-center gap-0.5 hover:underline"
                >
                  Ex-tax net in Costs
                  <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                </Link>
              ) : (
                "Gross incl. tax"
              )
            }
          />
          <KpiCard
            label="Cost-to-revenue"
            formula="Estimated AI provider cost divided by gross paid revenue in this range."
            estimated
            value={
              metrics.cost.costToRevenue === null
                ? "n/a"
                : formatPercent(metrics.cost.costToRevenue)
            }
            subtext="Provider cost / gross revenue"
          />
        </div>
      </section>

      {/* ── AI calls & reliability ────────────────────────────────────────── */}
      <section aria-label="AI calls and reliability" className="space-y-4">
        <h2 className="text-base font-semibold">AI calls &amp; reliability</h2>

        <DailyCallsChart daily={metrics.daily} />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Calls by kind */}
          <div className="bg-card rounded-lg border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
              <div>
                <h3 className="text-sm font-semibold">Calls by kind</h3>
                <p className="text-muted-foreground text-xs">
                  Volume, completion, failures, and provider cost per AI call
                  kind.
                </p>
              </div>
              {costsExplorerHref ? (
                <Link
                  href={costsExplorerHref}
                  className="text-primary text-xs font-medium hover:underline"
                >
                  Explore in Costs →
                </Link>
              ) : null}
            </div>
            <div className="p-4">
              {byKindRows.length === 0 ? (
                <EmptyState title="No AI calls by kind in this range" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="text-muted-foreground border-b">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Kind</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Total
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Completed
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Failed
                        </th>
                        <th className="pl-3 py-2 text-right font-medium">
                          Provider cost
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {byKindRows.map((row) => (
                        <tr key={row.kind}>
                          <td className="py-1.5 pr-3 font-medium">
                            {labelForKind(row.kind)}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {formatCount(row.total)}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {formatCount(row.completed)}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {formatCount(row.failed)}
                          </td>
                          <td className="pl-3 py-1.5 text-right">
                            <Money
                              microUsd={usdToMicroUsd(row.providerUsd)}
                              precision="auto"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Failures by category */}
          <div className="bg-card rounded-lg border">
            <div className="border-b p-4">
              <h3 className="text-sm font-semibold">Failures by category</h3>
              <p className="text-muted-foreground text-xs">
                Breakdown of failed AI calls by error category.
              </p>
            </div>
            <div className="p-4">
              {failureRows.length === 0 ? (
                <EmptyState
                  title="No failed calls in this range"
                  description="All recorded AI calls completed or were cancelled."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="text-muted-foreground border-b">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Category</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Failed calls
                        </th>
                        <th className="pl-3 py-2 text-right font-medium">
                          Share of failures
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {failureRows.map((row) => (
                        <tr key={row.category}>
                          <td className="py-1.5 pr-3 font-medium">
                            {labelForFailureCategory(row.category)}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {formatCount(row.count)}
                          </td>
                          <td className="pl-3 py-1.5 text-right">
                            {metrics.generations.failed > 0
                              ? formatPercent(
                                  row.count / metrics.generations.failed
                                )
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        <LatencyByModelChart latencyMs={metrics.latencyMs} />
      </section>

      {/* ── Cost & revenue ────────────────────────────────────────────────── */}
      <section aria-label="Cost and revenue" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Cost &amp; revenue</h2>
          <p className="text-muted-foreground text-xs">
            Revenue here is gross paid (including tax).{" "}
            {costsSummaryHref ? (
              <Link
                href={costsSummaryHref}
                className="text-primary font-medium hover:underline"
              >
                Costs
              </Link>
            ) : (
              "Costs"
            )}{" "}
            is the source of truth for ex-tax net revenue, Creem fees, and
            monthly P&amp;L.
          </p>
        </div>

        <DailyCostRevenueChart
          daily={metrics.daily}
          costsHref={costsSummaryHref}
        />

        {/* Plan breakdown */}
        <div className="bg-card rounded-lg border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
            <div>
              <h3 className="text-sm font-semibold">By plan</h3>
              <p className="text-muted-foreground text-xs">
                Provider cost, gross revenue, and credits burned per plan.
              </p>
            </div>
            {costsPlansHref ? (
              <Link
                href={costsPlansHref}
                className="text-primary text-xs font-medium hover:underline"
              >
                Plan unit economics →
              </Link>
            ) : null}
          </div>
          <div className="p-4">
            {planRows.length === 0 ? (
              <EmptyState title="No plan activity in this range" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Plan</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Provider cost
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Gross revenue
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Credits burned
                      </th>
                      <th className="pl-3 py-2 text-right font-medium">
                        Credits value
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {planRows.map((row) => (
                      <tr key={row.plan}>
                        <td className="py-1.5 pr-3 font-medium">
                          {labelForPlan(row.plan)}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Money
                            microUsd={usdToMicroUsd(row.providerUsd)}
                            precision="auto"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Money microUsd={usdToMicroUsd(row.revenueUsd)} />
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          <Credits amount={row.creditsBurned} />
                        </td>
                        <td className="pl-3 py-1.5 text-right">
                          <Money
                            microUsd={usdToMicroUsd(row.creditsBurnedUsd)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ── Product usage ─────────────────────────────────────────────────── */}
      <section aria-label="Product usage" className="space-y-4">
        <h2 className="text-base font-semibold">Product usage</h2>

        {/* Web search */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <SearchesByDayChart byDay={metrics.searches.byDay} />
          </div>
          <div className="bg-card flex flex-col justify-between gap-4 rounded-lg border p-4">
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">Web search summary</h3>
                <p className="text-muted-foreground text-xs">
                  Selected range plus month-to-date Google Search free tier (
                  {searchMtd.month}).
                </p>
              </div>
              <KeyValue
                items={[
                  {
                    label: "Executed (range)",
                    value: formatCount(metrics.searches.executed),
                  },
                  {
                    label: "Queries (range)",
                    value: formatCount(metrics.searches.queries),
                  },
                  {
                    label: "Surcharge billed",
                    value: (
                      <Money
                        microUsd={usdToMicroUsd(metrics.searches.surchargeUsd)}
                        precision="auto"
                      />
                    ),
                  },
                  {
                    label: "Provider cost",
                    value: (
                      <Money
                        microUsd={usdToMicroUsd(metrics.searches.providerUsd)}
                        precision="auto"
                      />
                    ),
                  },
                ]}
              />
            </div>

            <div className="space-y-1.5 border-t pt-3">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="font-medium">
                  MTD free quota ({searchMtd.month})
                </span>
                <span className="text-muted-foreground">
                  {formatCount(searchMtd.requests)} /{" "}
                  {formatCount(searchMtd.freeRequests)}
                </span>
              </div>
              <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
                <div
                  className="bg-primary h-full transition-all"
                  style={{ width: `${searchUsedPct}%` }}
                />
              </div>
              <p className="text-muted-foreground text-[11px] tabular-nums">
                {formatCount(searchMtd.freeRemaining)} free requests remaining ·{" "}
                {formatCount(searchMtd.queries)} MTD queries
              </p>
            </div>
          </div>
        </div>

        {/* Voice, Reviews, Notes */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Voice & read-aloud */}
          <div className="bg-card rounded-lg border">
            <div className="border-b p-4">
              <h3 className="text-sm font-semibold">Voice &amp; read-aloud</h3>
              <p className="text-muted-foreground text-xs">
                Audio duration and estimated provider cost.
              </p>
            </div>
            <div className="p-4">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="text-muted-foreground border-b">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Mode</th>
                    <th className="px-3 py-2 text-right font-medium">
                      Duration
                    </th>
                    <th className="pl-3 py-2 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  <tr>
                    <td className="py-1.5 pr-3 font-medium">Transcription</td>
                    <td className="px-3 py-1.5 text-right">
                      {formatAudioSeconds(metrics.voice.transcriptionSeconds)}
                    </td>
                    <td className="pl-3 py-1.5 text-right">
                      <Money
                        microUsd={usdToMicroUsd(metrics.voice.transcriptionUsd)}
                        precision="auto"
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-3 font-medium">Read-aloud</td>
                    <td className="px-3 py-1.5 text-right">
                      {formatAudioSeconds(metrics.voice.readAloudSeconds)}
                    </td>
                    <td className="pl-3 py-1.5 text-right">
                      <Money
                        microUsd={usdToMicroUsd(metrics.voice.readAloudUsd)}
                        precision="auto"
                      />
                    </td>
                  </tr>
                  <tr className="font-medium">
                    <td className="py-1.5 pr-3">Total</td>
                    <td className="px-3 py-1.5 text-right">
                      {formatAudioSeconds(
                        metrics.voice.transcriptionSeconds +
                          metrics.voice.readAloudSeconds
                      )}
                    </td>
                    <td className="pl-3 py-1.5 text-right">
                      <Money
                        microUsd={usdToMicroUsd(totalVoiceUsd)}
                        precision="auto"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Reviews */}
          <div className="bg-card rounded-lg border p-4">
            <h3 className="text-sm font-semibold">Document reviews</h3>
            <p className="text-muted-foreground mb-3 text-xs">
              Completed review runs and average provider cost.
            </p>
            <KeyValue
              items={[
                { label: "Reviews run", value: formatCount(metrics.reviews.count) },
                {
                  label: "Total provider cost",
                  value: (
                    <Money
                      microUsd={usdToMicroUsd(metrics.reviews.providerUsd)}
                      precision="auto"
                    />
                  ),
                },
                {
                  label: "Average cost / review",
                  value: (
                    <Money
                      microUsd={usdToMicroUsd(metrics.reviews.avgUsd)}
                      precision="auto"
                    />
                  ),
                },
              ]}
            />
          </div>

          {/* Notes */}
          <div className="bg-card rounded-lg border p-4">
            <h3 className="text-sm font-semibold">Notes</h3>
            <p className="text-muted-foreground mb-3 text-xs">
              Notes created in the selected range (aggregates only).
            </p>
            <KeyValue
              items={[
                {
                  label: "Notes created",
                  value: formatCount(metrics.notes.created),
                },
                {
                  label: "Active workspaces",
                  value: formatCount(metrics.notes.workspaces),
                },
              ]}
            />
          </div>
        </div>

        {/* Ask depth */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <AskDepthChart
              depthDistribution={metrics.asks.depthDistribution}
            />
          </div>
          <div className="bg-card rounded-lg border p-4">
            <h3 className="text-sm font-semibold">Ask summary</h3>
            <p className="text-muted-foreground mb-3 text-xs">
              Ask calls per active workspace in the selected range.
            </p>
            <KeyValue
              items={[
                {
                  label: "Ask calls",
                  value: formatCount(metrics.asks.generations),
                },
                {
                  label: "Active workspaces",
                  value: formatCount(metrics.asks.workspaces),
                },
                {
                  label: "Median per workspace (p50)",
                  value:
                    metrics.asks.perWorkspaceP50 === null
                      ? "n/a"
                      : formatCount(metrics.asks.perWorkspaceP50),
                },
                {
                  label: "Max per workspace",
                  value:
                    metrics.asks.perWorkspaceMax === null
                      ? "n/a"
                      : formatCount(metrics.asks.perWorkspaceMax),
                },
              ]}
            />
          </div>
        </div>
      </section>

      {/* ── Billing & sign-up funnel ──────────────────────────────────────── */}
      <section aria-label="Billing and sign-up funnel" className="space-y-4">
        <h2 className="text-base font-semibold">
          Billing &amp; sign-up funnel
        </h2>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Billing */}
          <div className="bg-card rounded-lg border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
              <div>
                <h3 className="text-sm font-semibold">Billing &amp; webhooks</h3>
                <p className="text-muted-foreground text-xs">
                  Payments, refunds, disputes, and Creem webhook health.
                </p>
              </div>
              {permissions.canReadBilling ? (
                <Link
                  href="/billing/events"
                  className="text-primary text-xs font-medium hover:underline"
                >
                  Billing events →
                </Link>
              ) : null}
            </div>
            <div className="p-4">
              <table className="w-full text-left text-xs tabular-nums">
                <tbody className="divide-y">
                  <tr>
                    <td className="text-muted-foreground py-1.5 pr-3">
                      Payments / payers
                    </td>
                    <td className="pl-3 py-1.5 text-right font-medium">
                      {formatCount(metrics.billing.payments)} payments ·{" "}
                      {formatCount(metrics.billing.payers)} payers
                    </td>
                  </tr>
                  <tr>
                    <td className="text-muted-foreground py-1.5 pr-3">
                      Gross paid revenue
                    </td>
                    <td className="pl-3 py-1.5 text-right font-medium">
                      <Money
                        microUsd={usdToMicroUsd(metrics.billing.revenueUsd)}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="text-muted-foreground py-1.5 pr-3">
                      Refunds (count / amount)
                    </td>
                    <td className="pl-3 py-1.5 text-right font-medium">
                      {formatCount(metrics.billing.refunds.count)} ·{" "}
                      <Money
                        microUsd={usdToMicroUsd(
                          metrics.billing.refunds.amountUsd
                        )}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td className="text-muted-foreground py-1.5 pr-3">
                      Refund breakdown (first / renewal)
                    </td>
                    <td className="pl-3 py-1.5 text-right font-medium">
                      {formatCount(metrics.billing.refunds.firstPurchase)} first
                      purchase · {formatCount(metrics.billing.refunds.renewal)}{" "}
                      renewal (
                      {metrics.billing.refunds.rate === null
                        ? "n/a"
                        : formatPercent(metrics.billing.refunds.rate)}
                      )
                    </td>
                  </tr>
                  <tr>
                    <td className="text-muted-foreground py-1.5 pr-3">
                      Disputes
                    </td>
                    <td className="pl-3 py-1.5 text-right font-medium">
                      {formatCount(metrics.billing.disputes.count)} (
                      {metrics.billing.disputes.rate === null
                        ? "n/a"
                        : formatPercent(metrics.billing.disputes.rate)}
                      )
                    </td>
                  </tr>
                  <tr>
                    <td className="text-muted-foreground py-1.5 pr-3">
                      Webhook issues
                    </td>
                    <td className="pl-3 py-1.5 text-right font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <StatusBadge
                          tone={
                            metrics.billing.webhooks.failed > 0
                              ? "danger"
                              : "neutral"
                          }
                        >
                          {formatCount(metrics.billing.webhooks.failed)} failed
                        </StatusBadge>
                        <StatusBadge
                          tone={
                            metrics.billing.webhooks.unprocessed > 0
                              ? "warning"
                              : "neutral"
                          }
                        >
                          {formatCount(metrics.billing.webhooks.unprocessed)}{" "}
                          unprocessed
                        </StatusBadge>
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <SignupFunnelChart funnel={metrics.funnel} />
        </div>
      </section>

      {/* ── Plan-limit hits (aggregate + per-person) ──────────────────────── */}
      <section aria-label="Plan-limit hits" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">Plan-limit hits</h2>
          <p className="text-muted-foreground text-xs tabular-nums">
            {formatCount(limitHits.totals.hits)} hits across{" "}
            {formatCount(limitHits.totals.people)} people (
            {formatCount(limitHits.totals.rows)} daily rows)
          </p>
        </div>

        {/* Summary by kind */}
        <div className="bg-card rounded-lg border">
          <div className="border-b p-4">
            <h3 className="text-sm font-semibold">Hits by limit kind</h3>
            <p className="text-muted-foreground text-xs">
              Distinct accounts and total hits per plan limit in the selected
              range.
            </p>
          </div>
          <div className="p-4">
            {limitKindSummaryRows.length === 0 ? (
              <EmptyState
                title="No plan-limit hits in this range"
                description="Accounts hitting daily credits, concurrency, search, voice, or read-aloud limits appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Limit</th>
                      <th className="px-3 py-2 font-medium">Meaning</th>
                      <th className="px-3 py-2 text-right font-medium">
                        People
                      </th>
                      <th className="pl-3 py-2 text-right font-medium">Hits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {limitKindSummaryRows.map((row) => (
                      <tr key={row.kind}>
                        <td className="py-1.5 pr-3 font-medium">
                          <Link
                            href={buildMetricsPageHref(range, {
                              kind: row.kind,
                              userId: filters.userId,
                            })}
                            className="text-primary hover:underline"
                          >
                            {labelForLimitKind(row.kind)}
                          </Link>
                        </td>
                        <td className="text-muted-foreground px-3 py-1.5">
                          {LIMIT_KIND_DESCRIPTIONS[
                            row.kind as keyof typeof LIMIT_KIND_DESCRIPTIONS
                          ] ?? row.kind}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {formatCount(row.people)}
                        </td>
                        <td className="pl-3 py-1.5 text-right">
                          {formatCount(row.hits)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Per-person filter bar */}
        <div className="bg-card space-y-4 rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">
                Per-person plan-limit hits
              </h3>
              <p className="text-muted-foreground text-xs">
                Top affected accounts and daily hit rows.
                {!limitHits.hasPii
                  ? " Emails are masked; names require the users.pii permission."
                  : ""}
              </p>
            </div>
            <LimitHitsFilters kind={filters.kind} userId={filters.userId} />
          </div>

          {/* Top accounts */}
          <div className="space-y-2">
            <h4 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
              Top accounts
            </h4>
            {limitHits.topAccounts.length === 0 ? (
              <EmptyState title="No matching accounts in this range" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Person</th>
                      <th className="px-3 py-2 font-medium">Plan</th>
                      <th className="px-3 py-2 text-right font-medium">Hits</th>
                      <th className="px-3 py-2 text-right font-medium">Days</th>
                      <th className="px-3 py-2 font-medium">Limits hit</th>
                      <th className="pl-3 py-2 text-right font-medium">
                        Last hit
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {limitHits.topAccounts.map((acc) => (
                      <tr key={acc.userId}>
                        <td className="py-2 pr-3">
                          <PersonCell
                            userId={acc.userId}
                            userEmail={acc.userEmail}
                            userName={acc.userName}
                            canReadUsers={permissions.canReadUsers}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge tone="neutral">
                            {labelForPlan(acc.plan)}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          {formatCount(acc.totalHits)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatCount(acc.daysHit)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {acc.kinds.map((k) => (
                              <StatusBadge key={k} tone="warning">
                                {labelForLimitKind(k)}
                              </StatusBadge>
                            ))}
                          </div>
                        </td>
                        <td className="pl-3 py-2 text-right">
                          <DateTime value={acc.lastAt} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Daily hit rows */}
          <div className="space-y-2 border-t pt-4">
            <h4 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
              Daily hit log
            </h4>
            {limitHits.items.length === 0 ? (
              <EmptyState title="No matching daily rows in this range" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="text-muted-foreground border-b">
                    <tr>
                      <th className="py-2 pr-3 font-medium">UTC day</th>
                      <th className="px-3 py-2 font-medium">Person</th>
                      <th className="px-3 py-2 font-medium">Plan</th>
                      <th className="px-3 py-2 font-medium">Limit</th>
                      <th className="px-3 py-2 text-right font-medium">Hits</th>
                      <th className="pl-3 py-2 text-right font-medium">
                        Last hit
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {limitHits.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 pr-3 font-mono">{item.day}</td>
                        <td className="px-3 py-2">
                          <PersonCell
                            userId={item.userId}
                            userEmail={item.userEmail}
                            userName={item.userName}
                            canReadUsers={permissions.canReadUsers}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge tone="neutral">
                            {labelForPlan(item.plan)}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-2">
                          {labelForLimitKind(item.kind)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          {formatCount(item.count)}
                        </td>
                        <td className="pl-3 py-2 text-right">
                          <DateTime value={item.lastAt} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {filters.cursor || limitHits.nextCursor ? (
              <div className="flex items-center justify-between pt-2 text-xs">
                {filters.cursor ? (
                  <Link
                    href={buildMetricsPageHref(range, {
                      kind: filters.kind,
                      userId: filters.userId,
                    })}
                    className="text-primary font-medium hover:underline"
                  >
                    ← First page
                  </Link>
                ) : (
                  <span />
                )}
                {limitHits.nextCursor ? (
                  <Link
                    href={buildMetricsPageHref(range, {
                      kind: filters.kind,
                      userId: filters.userId,
                      cursor: limitHits.nextCursor,
                    })}
                    className="text-primary font-medium hover:underline"
                  >
                    Next page →
                  </Link>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
