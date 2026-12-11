import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { loadCostExplorerData } from "@/server/services/costs";
import { isExplorerSortKey } from "@/lib/costs/explorer";
import { isExplorerMetric } from "@/lib/costs/labels";
import { parseCostRangeParams } from "@/lib/costs/ranges";
import { klecxCostBreakdownBySchema } from "@/lib/schemas/klecx/costs";
import { CostExplorerView } from "@/components/costs/cost-explorer-view";
import { CostRangePicker } from "@/components/costs/range-picker";
import { ErrorState, PageHeader } from "@/components/shared";

export const metadata: Metadata = { title: "Cost explorer" };

function first(
  params: Record<string, string | string[] | undefined>,
  key: string
): string | undefined {
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Costs → Explorer (`costs.read`, guide Step 3.3).
 * Group by kind / model / plan, switch metric, inspect chart + table view,
 * sort breakdown columns, and export formula-safe CSV.
 */
export default async function CostsExplorerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { admin, access } = await requirePermission("costs.read");
  const sp = await searchParams;
  const range = parseCostRangeParams(sp);

  const parsedBy = klecxCostBreakdownBySchema.safeParse(first(sp, "by") ?? "kind");
  const by = parsedBy.success ? parsedBy.data : "kind";

  const rawMetric = first(sp, "metric");
  const metric = isExplorerMetric(rawMetric) ? rawMetric : "providerCost";

  const rawSort = first(sp, "sort");
  const sortKey = isExplorerSortKey(rawSort) ? rawSort : "providerCost";
  const sortDir = first(sp, "dir") === "asc" ? "asc" : "desc";

  const actor = await actorFromSession(admin, await headers());
  const result = await loadCostExplorerData(actor, range, by);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Cost explorer"
        description="Slice AI usage and estimated provider cost by call kind, model, or payer plan."
        breadcrumbs={[
          { label: "Costs", href: "/costs" },
          { label: "Explorer" },
        ]}
      />

      <CostRangePicker range={range} />

      {!result.ok ? (
        <ErrorState
          title="Could not load cost explorer"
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
        <CostExplorerView
          range={range}
          by={by}
          metric={metric}
          sortKey={sortKey}
          sortDir={sortDir}
          breakdown={result.data.breakdown}
          timeseries={result.data.timeseries}
        />
      )}
    </div>
  );
}
