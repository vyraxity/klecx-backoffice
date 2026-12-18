import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Actor } from "@/server/authz/permissions";
import { loadOverviewMetrics } from "@/server/services/metrics";
import { StatusBadge } from "@/components/shared";

const count = (n: number) => n.toLocaleString("en-US");

/**
 * Overview card (guide Step 6.2, `metrics.read`): the last 7 UTC days of AI
 * calls, their success rate, failed webhooks and plan-limit hits, linking to
 * Operations → Metrics. Cost numbers stay on the Costs cards (Phase 3).
 */
export async function OverviewMetricsCard({ actor }: { actor: Actor }) {
  const res = await loadOverviewMetrics(actor);
  const m = res.ok ? res.data : null;
  const limitHits = m
    ? Object.values(m.limitHits).reduce((sum, k) => sum + k.hits, 0)
    : 0;
  const rate = m?.generations.successRate ?? null;
  return (
    <section
      aria-labelledby="overview-metrics-heading"
      className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="overview-metrics-heading" className="text-sm font-semibold">
          Last 7 days
        </h2>
        {!res.ok ? (
          <p className="text-muted-foreground text-sm">
            Couldn&apos;t reach Klecx ({res.error.message}).
          </p>
        ) : (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
            <span>{count(m!.generations.total)} AI calls</span>
            <StatusBadge
              tone={rate === null ? "neutral" : rate >= 0.98 ? "success" : rate >= 0.9 ? "warning" : "danger"}
              dot
            >
              {rate === null ? "No calls" : `${(rate * 100).toFixed(1)} % succeeded`}
            </StatusBadge>
            <span className="text-muted-foreground">
              {count(m!.billing.webhooks.failed)} failed webhooks ·{" "}
              {count(limitHits)} plan-limit hits
            </span>
          </p>
        )}
      </div>
      <Link
        href="/operations/metrics?preset=7d"
        className="hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
      >
        Metrics
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Link>
    </section>
  );
}
