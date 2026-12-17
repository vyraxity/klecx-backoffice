import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { getBudgetsOverview } from "@/server/services/budgets";
import { ErrorState, PageHeader } from "@/components/shared";
import { BudgetsView } from "@/components/costs/budgets-view";

export const metadata: Metadata = { title: "Budgets" };

/**
 * Costs → Budgets (guide Step 3.5, `costs.manage`): monthly budgets per vendor
 * against current-month spend, with automatic sync of the AI provider budget to
 * Klecx for `budget_exceeded` alerts.
 */
export default async function BudgetsPage() {
  const { admin } = await requirePermission("costs.manage");
  const actor = await actorFromSession(admin, await headers());
  const overview = await getBudgetsOverview(actor);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Budgets"
        description="Set monthly spending budgets per vendor. Saving the AI provider budget also updates Klecx so budget-exceeded alerts fire automatically."
        actions={
          <Link
            href="/costs/vendors"
            className="bg-card hover:bg-muted inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
          >
            Vendors &amp; invoices
          </Link>
        }
      />

      {overview.klecxSpendError ? (
        <ErrorState
          className="mb-6"
          title="Klecx's current-month estimates are missing"
          message={overview.klecxSpendError.message}
          requestId={
            "requestId" in overview.klecxSpendError
              ? overview.klecxSpendError.requestId
              : null
          }
        />
      ) : null}

      <BudgetsView
        month={overview.month}
        vendors={overview.vendors.map((v) => ({
          vendor: v.vendor,
          name: v.name,
          currentBudgetMicroUsd:
            v.currentBudgetMicroUsd === null
              ? null
              : v.currentBudgetMicroUsd.toString(),
          currentSpendMicroUsd:
            v.currentSpendMicroUsd === null
              ? null
              : v.currentSpendMicroUsd.toString(),
          spendBasis: v.spendBasis,
          upcoming: v.upcoming.map((u) => ({
            effectiveFrom: u.effectiveFrom,
            amountMicroUsd:
              u.amountMicroUsd === null ? null : u.amountMicroUsd.toString(),
          })),
        }))}
        aiSync={{
          backofficeMicroUsd:
            overview.aiBudgetSync.backofficeMicroUsd === null
              ? null
              : overview.aiBudgetSync.backofficeMicroUsd.toString(),
          klecxMicroUsd:
            overview.aiBudgetSync.klecxMicroUsd === null
              ? null
              : overview.aiBudgetSync.klecxMicroUsd.toString(),
          klecxUpdatedAt: overview.aiBudgetSync.klecxUpdatedAt,
          inSync: overview.aiBudgetSync.inSync,
          errorMessage: overview.aiBudgetSync.error?.message ?? null,
        }}
      />
    </div>
  );
}
