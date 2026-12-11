import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ShieldAlert } from "lucide-react";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { loadTopAccountsData } from "@/server/services/costs";
import { COST_FORMULAS, labelForPlanInterval } from "@/lib/costs/labels";
import { formatCount, parseCostRangeParams } from "@/lib/costs/ranges";
import { personPath } from "@/lib/routes/people";
import {
  EstimatedBadge,
  FormulaTooltip,
} from "@/components/costs/formula-tooltip";
import { CostRangePicker } from "@/components/costs/range-picker";
import { TopAccountsChart } from "@/components/costs/top-accounts-chart";
import {
  Credits,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  StatusBadge,
} from "@/components/shared";

export const metadata: Metadata = { title: "Top accounts by cost" };

/**
 * Costs → Top accounts (`costs.accounts`, guide Step 3.3).
 * Lists the 50 costliest accounts in the selected UTC range, linking each
 * resolved `userId` to `/people/<userId>` (Step 4.1's person page). Email is
 * populated by Klecx only when the admin also holds `users.pii`.
 */
export default async function CostsTopAccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { admin, access } = await requirePermission("costs.accounts");
  const sp = await searchParams;
  const range = parseCostRangeParams(sp);
  const actor = await actorFromSession(admin, await headers());
  const result = await loadTopAccountsData(actor, range, 50);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Top accounts by cost"
        description="The 50 highest-cost billed accounts in the selected UTC period, ranked by estimated AI provider cost."
        breadcrumbs={[
          { label: "Costs", href: "/costs" },
          { label: "Top accounts" },
        ]}
      />

      <CostRangePicker range={range} />

      {!result.ok ? (
        <ErrorState
          title="Could not load top accounts"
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
          {!result.data.hasPii ? (
            <div
              role="note"
              className="bg-muted/50 text-muted-foreground flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs"
            >
              <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>
                Account emails are hidden because your role does not include{" "}
                <code className="font-mono">users.pii</code>. Account IDs still
                link to the account page.
              </span>
            </div>
          ) : null}

          <TopAccountsChart
            accounts={result.data.accounts}
            hasPii={result.data.hasPii}
          />

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">
                  Top {result.data.accounts.length}{" "}
                  {result.data.accounts.length === 1 ? "account" : "accounts"}
                </h2>
                <EstimatedBadge />
              </div>
              <span className="text-muted-foreground text-xs">
                Aggregated per billed account (no per-call list, guide A4)
              </span>
            </div>

            {result.data.accounts.length === 0 ? (
              <EmptyState
                title="No account usage in this range"
                description="No billed accounts recorded AI usage in the selected UTC range."
              />
            ) : (
              <div className="bg-card overflow-x-auto rounded-lg border">
                <table className="w-full border-collapse text-sm">
                  <caption className="sr-only">
                    Top accounts ranked by estimated AI provider cost
                  </caption>
                  <thead className="text-muted-foreground bg-muted/40 border-b">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium whitespace-nowrap">
                        #
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium whitespace-nowrap">
                        Account
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium whitespace-nowrap">
                        Plan
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                        Calls
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          Provider cost (est.)
                          <FormulaTooltip
                            label="Provider cost"
                            formula={COST_FORMULAS.providerCost}
                          />
                        </span>
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          Credits
                          <FormulaTooltip
                            label="Credits charged"
                            formula={COST_FORMULAS.creditsUsed}
                          />
                        </span>
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          Realized value
                          <FormulaTooltip
                            label="Realized value"
                            formula={COST_FORMULAS.realizedValue}
                          />
                        </span>
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end text-xs font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          Call margin (est.)
                          <FormulaTooltip
                            label="Call margin"
                            formula={COST_FORMULAS.callMargin}
                          />
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.data.accounts.map((row, idx) => {
                      const primaryLabel =
                        result.data.hasPii && row.email
                          ? row.email
                          : (row.userId ?? row.billedAccountId);
                      const planTone =
                        row.plan === "PRO"
                          ? "info"
                          : row.plan === "STANDARD"
                            ? "success"
                            : row.plan === "LITE"
                              ? "neutral"
                              : "warning";

                      return (
                        <tr
                          key={row.billedAccountId}
                          className="hover:bg-muted/30 border-b tabular-nums last:border-0"
                        >
                          <td className="text-muted-foreground px-3 py-2.5 text-xs">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5">
                            {row.userId ? (
                              <Link
                                href={personPath(row.userId)}
                                className="hover:underline block font-medium"
                              >
                                {primaryLabel}
                              </Link>
                            ) : (
                              <span className="block font-medium">
                                {primaryLabel}
                              </span>
                            )}
                            <span className="text-muted-foreground block font-mono text-xs">
                              {row.userId
                                ? `${row.userId} · ${row.billedAccountId}`
                                : `${row.billedAccountId} (user removed)`}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <StatusBadge tone={planTone}>
                              {labelForPlanInterval(row.plan, row.interval)}
                            </StatusBadge>
                          </td>
                          <td className="px-3 py-2.5 text-end whitespace-nowrap">
                            {formatCount(row.calls)}
                          </td>
                          <td className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                            <Money
                              microUsd={BigInt(
                                Math.round(row.providerCostMicroUsd)
                              )}
                              precision="auto"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-end whitespace-nowrap">
                            <Credits amount={row.creditsCharged} />
                          </td>
                          <td className="px-3 py-2.5 text-end whitespace-nowrap">
                            <Money
                              microUsd={BigInt(
                                Math.round(row.realizedValueMicroUsd)
                              )}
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
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
