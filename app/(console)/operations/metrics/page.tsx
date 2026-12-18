import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowRight } from "lucide-react";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { loadMetricsDashboard } from "@/server/services/metrics";
import { CostRangePicker } from "@/components/costs/range-picker";
import { MetricsDashboard } from "@/components/metrics/metrics-dashboard";
import { ErrorState, PageHeader } from "@/components/shared";
import {
  MAX_METRICS_DAYS,
  costsHrefForRange,
  parseMetricsRangeParams,
} from "@/lib/metrics/ranges";
import { isLimitKind, type LimitKind } from "@/lib/schemas/klecx/metrics";

export const metadata: Metadata = { title: "Metrics" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(
  value: string | string[] | undefined
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Operations → Metrics (guide Step 6.2, `metrics.read`).
 *
 * Displays every operational metric from Klecx's `GET /api/v1/admin/metrics`
 * plus the per-person plan-limit hits view from `GET /api/v1/admin/limit-hits`.
 * Date range is URL-synced (UTC, up to 92 days). Cost figures link to Costs.
 */
export default async function MetricsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { admin, access } = await requirePermission("metrics.read");
  const sp = await searchParams;
  const range = parseMetricsRangeParams(sp);

  const rawKind = firstParam(sp.kind);
  const limitKind: LimitKind | undefined =
    rawKind && isLimitKind(rawKind) ? rawKind : undefined;
  const rawUserId = firstParam(sp.userId)?.trim();
  const limitUserId = rawUserId ? rawUserId : undefined;
  const rawCursor = firstParam(sp.cursor)?.trim();
  const limitCursor = rawCursor ? rawCursor : undefined;

  const actor = await actorFromSession(admin, await headers());
  const result = await loadMetricsDashboard(actor, {
    range,
    limitKind,
    limitUserId,
    limitCursor,
  });

  const canReadCosts = access.permissions.has("costs.read");
  const canReadUsers = access.permissions.has("users.read");
  const canReadBilling = access.permissions.has("billing.read");
  const canManageConnection = access.permissions.has("settings.manage");

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Metrics"
        description="Operational metrics across AI calls, latency, product usage, billing, sign-up funnel, and plan-limit hits (UTC)."
        actions={
          canReadCosts ? (
            <Link
              href={costsHrefForRange("/costs", range)}
              className="bg-card hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
            >
              Open Costs
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          ) : null
        }
      />

      <CostRangePicker
        range={range}
        maxDays={MAX_METRICS_DAYS}
        clearParams={["cursor"]}
      />

      {!result.ok ? (
        <ErrorState
          title="Could not load metrics from Klecx"
          message={result.error.message}
          requestId={result.error.requestId}
          action={
            canManageConnection ? (
              <Link
                href="/admin/connection"
                className="text-primary text-xs font-medium hover:underline"
              >
                Check Klecx connection →
              </Link>
            ) : undefined
          }
        />
      ) : (
        <MetricsDashboard
          range={range}
          metrics={result.data.metrics}
          limitHits={result.data.limitHits}
          filters={{
            kind: limitKind,
            userId: limitUserId,
            cursor: limitCursor,
          }}
          permissions={{
            canReadCosts,
            canReadUsers,
            canReadBilling,
          }}
        />
      )}
    </div>
  );
}
