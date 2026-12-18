import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowRight } from "lucide-react";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { db } from "@/server/db/client";
import { loadOverviewCostData } from "@/server/services/costs";
import { navFor } from "@/lib/permissions/nav";
import { COST_FORMULAS } from "@/lib/costs/labels";
import {
  computeDeltaPct,
  formatCount,
  formatPercent,
} from "@/lib/costs/ranges";
import { KpiCard } from "@/components/costs/kpi-card";
import { SearchFreeTierCard } from "@/components/costs/search-free-tier-card";
import { BillingAttentionCard } from "@/components/billing/billing-attention-card";
import { OpenAlertsCard } from "@/components/alerts/open-alerts-card";
import { OverviewMetricsCard } from "@/components/metrics/overview-metrics-card";
import { FailedJobsCard } from "@/components/jobs/failed-jobs-card";
import {
  Credits,
  ErrorState,
  KeyValue,
  Money,
  PageHeader,
  StatusBadge,
} from "@/components/shared";

export const metadata: Metadata = { title: "Overview" };

/**
 * Console Overview (guide Step 3.3).
 *
 * Every card is gated on its permission: cost & paying-account cards load only
 * when the staff member holds `costs.read`. Open alerts (Step 6.3) show with
 * `alerts.read`, background jobs needing attention (Step 6.4) with `jobs.read`,
 * billing events needing attention (Step 5.3) with `billing.read`.
 */
export default async function HomePage() {
  const { admin, access } = await requirePermission(null);
  const canReadCosts = access.permissions.has("costs.read");
  const canManageConnection = access.permissions.has("settings.manage");
  const canReadBilling = access.permissions.has("billing.read");
  const canReadAlerts = access.permissions.has("alerts.read");
  const canReadMetrics = access.permissions.has("metrics.read");
  const canReadJobs = access.permissions.has("jobs.read");

  const [roleRows, costResult] = await Promise.all([
    db.adminRole.findMany({
      where: { adminId: admin.id },
      select: { role: { select: { name: true } } },
      orderBy: { grantedAt: "asc" },
    }),
    canReadCosts
      ? actorFromSession(admin, await headers()).then((actor) =>
          loadOverviewCostData(actor)
        )
      : Promise.resolve(null),
  ]);

  const roleNames = roleRows.map((r) => r.role.name);
  const availableItems = navFor(access.permissions)
    .flatMap((g) => g.items)
    .filter((item) => item.href !== "/");

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Overview"
        description={
          canReadCosts
            ? `Signed in as ${admin.name || admin.email}. Month-to-date cost and revenue snapshot (UTC).`
            : `Signed in as ${admin.name || admin.email}.`
        }
        actions={
          canReadCosts ? (
            <Link
              href="/costs"
              className="bg-card hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
            >
              Open Cost summary
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          ) : null
        }
      />

      {canReadCosts && costResult ? (
        costResult.ok ? (
          <section
            aria-label="Month-to-date costs and revenue"
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                Month-to-date ({costResult.data.summary.range.from} to{" "}
                {costResult.data.summary.range.to} UTC)
              </h2>
              <span className="text-muted-foreground text-xs">
                Compared against the preceding{" "}
                {costResult.data.summary.range.days}-day window
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <KpiCard
                label="MTD net revenue"
                formula={COST_FORMULAS.netRevenue}
                estimated={!costResult.data.netRevenue.current.feeReported}
                value={
                  <Money
                    microUsd={costResult.data.netRevenue.current.netMicroUsd}
                  />
                }
                deltaPct={computeDeltaPct(
                  Number(costResult.data.netRevenue.current.netMicroUsd),
                  Number(costResult.data.netRevenue.previous.netMicroUsd)
                )}
                deltaPolarity="higher"
                deltaLabel="vs prior window"
                subtext={
                  <span>
                    Ex-tax, after{" "}
                    <Money
                      microUsd={costResult.data.netRevenue.current.feeMicroUsd}
                    />{" "}
                    {costResult.data.netRevenue.current.feeReported
                      ? "Creem fees"
                      : "estimated Creem fees"}{" "}
                    ·{" "}
                    {formatCount(costResult.data.summary.current.paymentCount)}{" "}
                    payments
                  </span>
                }
              />

              <KpiCard
                label="MTD AI provider cost"
                formula={COST_FORMULAS.providerCost}
                estimated
                value={
                  <Money
                    microUsd={BigInt(
                      Math.round(
                        costResult.data.summary.current.providerCostMicroUsd
                      )
                    )}
                    precision="auto"
                  />
                }
                deltaPct={computeDeltaPct(
                  costResult.data.summary.current.providerCostMicroUsd,
                  costResult.data.summary.previous.providerCostMicroUsd
                )}
                deltaPolarity="lower"
                deltaLabel="vs prior window"
                subtext={
                  <span>
                    {formatCount(costResult.data.summary.current.calls)} calls (
                    {formatCount(costResult.data.summary.current.failedCalls)}{" "}
                    failed)
                  </span>
                }
              />

              <KpiCard
                label="MTD call margin"
                formula={COST_FORMULAS.callMargin}
                estimated
                value={formatPercent(costResult.data.summary.current.marginPct)}
                deltaPct={
                  costResult.data.summary.current.marginPct !== null &&
                  costResult.data.summary.previous.marginPct !== null
                    ? costResult.data.summary.current.marginPct -
                      costResult.data.summary.previous.marginPct
                    : null
                }
                deltaPolarity="higher"
                deltaLabel="margin pts"
                subtext={
                  <span>
                    <Money
                      microUsd={BigInt(
                        Math.round(
                          costResult.data.summary.current.marginMicroUsd
                        )
                      )}
                      precision="auto"
                      signed
                      colorize
                    />{" "}
                    · List:{" "}
                    {formatPercent(
                      costResult.data.summary.current.listMarginPct
                    )}
                  </span>
                }
              />

              <KpiCard
                label="Paying accounts"
                formula={COST_FORMULAS.payingAccounts}
                value={
                  costResult.data.snapshot.latest?.accounts.payingTotal !==
                    null &&
                  costResult.data.snapshot.latest?.accounts.payingTotal !==
                    undefined
                    ? formatCount(
                        costResult.data.snapshot.latest.accounts.payingTotal
                      )
                    : "—"
                }
                subtext={
                  costResult.data.snapshot.latest?.accounts.payingByPlan ? (
                    <span className="tabular-nums">
                      Lite{" "}
                      {formatCount(
                        costResult.data.snapshot.latest.accounts.payingByPlan
                          .LITE
                      )}{" "}
                      · Std{" "}
                      {formatCount(
                        costResult.data.snapshot.latest.accounts.payingByPlan
                          .STANDARD
                      )}{" "}
                      · Pro{" "}
                      {formatCount(
                        costResult.data.snapshot.latest.accounts.payingByPlan
                          .PRO
                      )}
                    </span>
                  ) : (
                    <span>Not captured yet for this period</span>
                  )
                }
              />

              <KpiCard
                label="MTD credits used"
                formula={COST_FORMULAS.creditsUsed}
                value={
                  <Credits
                    amount={costResult.data.summary.current.creditsCharged}
                  />
                }
                deltaPct={computeDeltaPct(
                  costResult.data.summary.current.creditsCharged,
                  costResult.data.summary.previous.creditsCharged
                )}
                deltaPolarity="neutral"
                deltaLabel="vs prior window"
                subtext={
                  <span>
                    Realized:{" "}
                    <Money
                      microUsd={BigInt(
                        Math.round(
                          costResult.data.summary.current.realizedValueMicroUsd
                        )
                      )}
                      precision="auto"
                    />
                  </span>
                }
              />
            </div>

            <SearchFreeTierCard searches={costResult.data.summary.searches} />
          </section>
        ) : (
          <ErrorState
            title="Could not load Klecx cost summary"
            message={costResult.error.message}
            requestId={
              costResult.error.klecxRequestId ?? costResult.error.requestId
            }
            action={
              canManageConnection ? (
                <Link
                  href="/admin/connection"
                  className="bg-card hover:bg-muted inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium"
                >
                  Check Klecx connection
                </Link>
              ) : undefined
            }
          />
        )
      ) : null}

      {canReadMetrics ? (
        <OverviewMetricsCard actor={await actorFromSession(admin, await headers())} />
      ) : null}

      {canReadAlerts ? (
        <OpenAlertsCard actor={await actorFromSession(admin, await headers())} />
      ) : null}

      {canReadBilling ? (
        <BillingAttentionCard actor={await actorFromSession(admin, await headers())} />
      ) : null}

      {canReadJobs ? (
        <FailedJobsCard actor={await actorFromSession(admin, await headers())} />
      ) : null}

      <KeyValue
        title="Your access"
        columns={3}
        items={[
          {
            label: "Roles",
            value:
              roleNames.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {roleNames.map((name) => (
                    <StatusBadge key={name} tone="info">
                      {name}
                    </StatusBadge>
                  ))}
                </div>
              ) : (
                "—"
              ),
          },
          {
            label: "Permissions",
            value: `${access.permissions.size} granted`,
          },
          {
            label: "Credit adjustment limit",
            value:
              access.creditAdjustLimit === null ? (
                "None"
              ) : (
                <Credits amount={access.creditAdjustLimit} />
              ),
          },
        ]}
      />

      {availableItems.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Available sections</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {availableItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="bg-card hover:bg-muted/50 group flex items-center justify-between rounded-lg border p-4 transition-colors"
              >
                <div>
                  <p className="text-muted-foreground text-xs">{item.group}</p>
                  <p className="mt-0.5 text-sm font-medium">{item.label}</p>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="text-muted-foreground h-4 w-4 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
