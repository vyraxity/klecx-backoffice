import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { loadCostPlansData } from "@/server/services/costs";
import { COST_FORMULAS, labelForPlanInterval } from "@/lib/costs/labels";
import {
  formatCount,
  formatPercent,
  parseCostRangeParams,
} from "@/lib/costs/ranges";
import {
  EstimatedBadge,
  FormulaTooltip,
} from "@/components/costs/formula-tooltip";
import { PlansUnitEconomicsChart } from "@/components/costs/plans-unit-economics-chart";
import { CostRangePicker } from "@/components/costs/range-picker";
import { WhatIfSimulator } from "@/components/costs/what-if-simulator";
import {
  Credits,
  ErrorState,
  Money,
  PageHeader,
  StatusBadge,
} from "@/components/shared";

export const metadata: Metadata = { title: "Plans & unit economics" };

/**
 * Costs → Plans / Unit economics (`costs.read`, guide Step 3.3).
 * Per plan and billing interval: price, credits, value per credit, average
 * provider cost per paying account, cost distribution (mean/median/p95),
 * margin per account, share of accounts costing more than they paid, chart +
 * table view, and the browser-only What-if simulator.
 */
export default async function CostsPlansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { admin, access } = await requirePermission("costs.read");
  const sp = await searchParams;
  const range = parseCostRangeParams(sp);
  const actor = await actorFromSession(admin, await headers());
  const result = await loadCostPlansData(actor, range);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Plans & unit economics"
        description="Per-plan pricing, credit value, estimated provider cost per account, and browser-side margin modeling."
        breadcrumbs={[
          { label: "Costs", href: "/costs" },
          { label: "Plans" },
        ]}
      />

      <CostRangePicker range={range} />

      {!result.ok ? (
        <ErrorState
          title="Could not load unit economics"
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
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">
                  Unit economics by plan &amp; interval
                </h2>
                <EstimatedBadge />
              </div>
              <span className="text-muted-foreground text-xs">
                Free allowances realize $0 (provider cost is acquisition cost, A5 §2)
              </span>
            </div>

            <div className="bg-card overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse text-sm">
                <caption className="sr-only">
                  Unit economics per plan and billing interval
                </caption>
                <thead className="text-muted-foreground bg-muted/40 border-b">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium whitespace-nowrap">
                      Plan &amp; interval
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      Price / mo
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      Credits / mo
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Value / credit
                        <FormulaTooltip
                          label="Value per credit"
                          formula={COST_FORMULAS.valuePerCredit}
                        />
                      </span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      Paying (active)
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Avg cost / paying (est.)
                        <FormulaTooltip
                          label="Average provider cost per paying account"
                          formula={COST_FORMULAS.avgCostPerPayingAccount}
                        />
                      </span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Median / P95 (est.)
                        <FormulaTooltip
                          label="Median and P95 provider cost"
                          formula={COST_FORMULAS.costDistribution}
                        />
                      </span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Margin / acct (est.)
                        <FormulaTooltip
                          label="Margin per account"
                          formula={COST_FORMULAS.marginPerAccount}
                        />
                      </span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        Over payment
                        <FormulaTooltip
                          label="Accounts costing more than they paid"
                          formula={COST_FORMULAS.accountsOverPayment}
                        />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.unitEconomics.rows.map((row) => {
                    const isFree = row.plan === "FREE";
                    const valuePerCreditMicro =
                      !isFree && row.planCreditsPerMonth > 0
                        ? Math.round(
                            row.planPriceMonthlyMicroUsd /
                              row.planCreditsPerMonth
                          )
                        : 0;
                    const avgCostPerPayingMicro =
                      !isFree && row.payingAccounts > 0
                        ? Math.round(
                            row.totalProviderCostMicroUsd / row.payingAccounts
                          )
                        : row.providerCostMeanMicroUsd;
                    const overDenom = isFree
                      ? row.activeAccounts
                      : row.payingAccounts > 0
                        ? row.payingAccounts
                        : row.activeAccounts;
                    const overShare =
                      overDenom > 0
                        ? row.accountsOverPaymentCount / overDenom
                        : null;

                    return (
                      <tr
                        key={`${row.plan}-${row.interval ?? "none"}`}
                        className="hover:bg-muted/30 border-b tabular-nums last:border-0"
                      >
                        <td className="px-3 py-2.5 font-medium whitespace-nowrap">
                          {labelForPlanInterval(row.plan, row.interval)}
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <Money
                            microUsd={BigInt(
                              Math.round(row.planPriceMonthlyMicroUsd)
                            )}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <Credits amount={row.planCreditsPerMonth} />
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <Money
                            microUsd={BigInt(valuePerCreditMicro)}
                            precision="exact"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <span>{formatCount(row.payingAccounts)}</span>{" "}
                          <span className="text-muted-foreground text-xs">
                            ({formatCount(row.activeAccounts)})
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <Money
                            microUsd={
                              avgCostPerPayingMicro !== null
                                ? BigInt(Math.round(avgCostPerPayingMicro))
                                : null
                            }
                            precision="auto"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-end text-xs whitespace-nowrap">
                          <Money
                            microUsd={
                              row.providerCostMedianMicroUsd !== null
                                ? BigInt(
                                    Math.round(row.providerCostMedianMicroUsd)
                                  )
                                : null
                            }
                            precision="auto"
                          />{" "}
                          /{" "}
                          <Money
                            microUsd={
                              row.providerCostP95MicroUsd !== null
                                ? BigInt(
                                    Math.round(row.providerCostP95MicroUsd)
                                  )
                                : null
                            }
                            precision="auto"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <Money
                            microUsd={
                              row.marginPerAccountMicroUsd !== null
                                ? BigInt(
                                    Math.round(row.marginPerAccountMicroUsd)
                                  )
                                : row.realizedMarginPerAccountMicroUsd !== null
                                  ? BigInt(
                                      Math.round(
                                        row.realizedMarginPerAccountMicroUsd
                                      )
                                    )
                                  : null
                            }
                            precision="auto"
                            signed
                            colorize
                          />
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          {overShare === null ? (
                            "—"
                          ) : (
                            <span className="inline-flex items-center gap-1.5">
                              <span>
                                {formatCount(row.accountsOverPaymentCount)}
                              </span>
                              <StatusBadge
                                tone={
                                  isFree
                                    ? "neutral"
                                    : overShare > 0.1
                                      ? "danger"
                                      : overShare > 0
                                        ? "warning"
                                        : "success"
                                }
                              >
                                {formatPercent(overShare)}
                              </StatusBadge>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <PlansUnitEconomicsChart rows={result.data.unitEconomics.rows} />

          <WhatIfSimulator
            baselineUnitEconomics={result.data.whatIfBaseline.unitEconomics}
            baselineModelBreakdown={result.data.whatIfBaseline.modelBreakdown}
          />
        </>
      )}
    </div>
  );
}
