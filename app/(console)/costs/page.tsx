import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { loadCostSummaryData } from "@/server/services/costs";
import { COST_FORMULAS } from "@/lib/costs/labels";
import {
  computeDeltaPct,
  formatCount,
  formatPercent,
  parseCostRangeParams,
} from "@/lib/costs/ranges";
import { CostRangePicker } from "@/components/costs/range-picker";
import { CostSummaryChart } from "@/components/costs/cost-summary-chart";
import { KpiCard } from "@/components/costs/kpi-card";
import { SearchFreeTierCard } from "@/components/costs/search-free-tier-card";
import { Credits, ErrorState, Money, PageHeader } from "@/components/shared";

export const metadata: Metadata = { title: "Cost summary" };

/**
 * Costs → Summary (`costs.read`, guide Step 3.3).
 * Range picker, summary cards with change vs previous period, grounded search
 * free-tier tracker, and stacked area chart of provider cost by kind overlaid
 * with realized value (with Table view).
 */
export default async function CostsSummaryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { admin, access } = await requirePermission("costs.read");
  const sp = await searchParams;
  const range = parseCostRangeParams(sp);
  const actor = await actorFromSession(admin, await headers());
  const result = await loadCostSummaryData(actor, range);

  const deltaLabel = `vs prev ${range.days}d`;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Cost summary"
        description="Estimated AI provider costs against realized credit value and subscription revenue (UTC calendar days)."
        breadcrumbs={[{ label: "Costs" }, { label: "Summary" }]}
      />

      <CostRangePicker range={range} />

      {!result.ok ? (
        <ErrorState
          title="Could not load cost summary"
          message={result.error.message}
          requestId={result.error.klecxRequestId ?? result.error.requestId}
          action={
            access.permissions.has("settings.manage") ? (
              <Link
                href="/admin/connection"
                className="bg-card hover:bg-muted inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium"
              >
                Check Klecx connection
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <section
            aria-label="Period totals"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <KpiCard
              label="AI provider cost"
              formula={COST_FORMULAS.providerCost}
              estimated
              value={
                <Money
                  microUsd={BigInt(
                    Math.round(result.data.summary.current.providerCostMicroUsd)
                  )}
                  precision="auto"
                />
              }
              deltaPct={computeDeltaPct(
                result.data.summary.current.providerCostMicroUsd,
                result.data.summary.previous.providerCostMicroUsd
              )}
              deltaPolarity="lower"
              deltaLabel={deltaLabel}
              subtext={
                <span>
                  Previous:{" "}
                  <Money
                    microUsd={BigInt(
                      Math.round(
                        result.data.summary.previous.providerCostMicroUsd
                      )
                    )}
                    precision="auto"
                  />
                </span>
              }
            />

            <KpiCard
              label="Realized credit value"
              formula={COST_FORMULAS.realizedValue}
              value={
                <Money
                  microUsd={BigInt(
                    Math.round(
                      result.data.summary.current.realizedValueMicroUsd
                    )
                  )}
                  precision="auto"
                />
              }
              deltaPct={computeDeltaPct(
                result.data.summary.current.realizedValueMicroUsd,
                result.data.summary.previous.realizedValueMicroUsd
              )}
              deltaPolarity="higher"
              deltaLabel={deltaLabel}
              subtext={
                <span>
                  List value:{" "}
                  <Money
                    microUsd={BigInt(
                      Math.round(result.data.summary.current.listValueMicroUsd)
                    )}
                    precision="auto"
                  />
                </span>
              }
            />

            <KpiCard
              label="Call margin"
              formula={COST_FORMULAS.callMargin}
              estimated
              value={
                <span className="inline-flex items-baseline gap-2">
                  <Money
                    microUsd={BigInt(
                      Math.round(result.data.summary.current.marginMicroUsd)
                    )}
                    precision="auto"
                    signed
                    colorize
                  />
                  <span className="text-muted-foreground text-base font-medium">
                    ({formatPercent(result.data.summary.current.marginPct)})
                  </span>
                </span>
              }
              deltaPct={computeDeltaPct(
                result.data.summary.current.marginMicroUsd,
                result.data.summary.previous.marginMicroUsd
              )}
              deltaPolarity="higher"
              deltaLabel={deltaLabel}
              subtext={
                <span>
                  List margin:{" "}
                  <Money
                    microUsd={BigInt(
                      Math.round(result.data.summary.current.listMarginMicroUsd)
                    )}
                    precision="auto"
                    signed
                  />{" "}
                  ({formatPercent(result.data.summary.current.listMarginPct)})
                </span>
              }
            />

            <KpiCard
              label="Net revenue"
              formula={COST_FORMULAS.netRevenue}
              estimated={!result.data.netRevenue.current.feeReported}
              value={
                <Money microUsd={result.data.netRevenue.current.netMicroUsd} />
              }
              deltaPct={computeDeltaPct(
                Number(result.data.netRevenue.current.netMicroUsd),
                Number(result.data.netRevenue.previous.netMicroUsd)
              )}
              deltaPolarity="higher"
              deltaLabel={deltaLabel}
              subtext={
                <span>
                  Gross{" "}
                  <Money
                    microUsd={BigInt(
                      Math.round(
                        result.data.summary.current.grossRevenueMicroUsd
                      )
                    )}
                  />{" "}
                  − Refunds{" "}
                  <Money
                    microUsd={BigInt(
                      Math.round(result.data.summary.current.refundsMicroUsd)
                    )}
                  />{" "}
                  − Fees{" "}
                  <Money
                    microUsd={result.data.netRevenue.current.feeMicroUsd}
                  />{" "}
                  (ex-tax)
                </span>
              }
            />

            <KpiCard
              label="Credits & AI calls"
              formula={COST_FORMULAS.creditsUsed}
              value={
                <Credits amount={result.data.summary.current.creditsCharged} />
              }
              deltaPct={computeDeltaPct(
                result.data.summary.current.creditsCharged,
                result.data.summary.previous.creditsCharged
              )}
              deltaPolarity="neutral"
              deltaLabel={deltaLabel}
              subtext={
                <span>
                  {formatCount(result.data.summary.current.calls)} calls ·{" "}
                  {formatCount(result.data.summary.current.failedCalls)} failed
                </span>
              }
            />

            <KpiCard
              label="Unused credits (breakage)"
              formula={COST_FORMULAS.breakage}
              value={
                <Money
                  microUsd={BigInt(
                    Math.round(result.data.summary.current.breakageMicroUsd)
                  )}
                  signed
                />
              }
              deltaPct={computeDeltaPct(
                result.data.summary.current.breakageMicroUsd,
                result.data.summary.previous.breakageMicroUsd
              )}
              deltaPolarity="neutral"
              deltaLabel={deltaLabel}
              subtext={
                <span>
                  Net revenue before fees (
                  <Money
                    microUsd={BigInt(
                      Math.round(
                        result.data.summary.current.netRevenueBeforeFeesMicroUsd
                      )
                    )}
                  />
                  ) − realized credit value
                </span>
              }
            />
          </section>

          <SearchFreeTierCard searches={result.data.summary.searches} />

          <CostSummaryChart timeseries={result.data.timeseries} />
        </>
      )}
    </div>
  );
}
