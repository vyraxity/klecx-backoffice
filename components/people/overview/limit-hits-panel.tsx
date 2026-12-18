import Link from "next/link";
import { loadPersonLimitHits } from "@/server/services/metrics";
import { DateTime, ErrorState, StatusBadge } from "@/components/shared";
import { formatCount } from "@/lib/costs/ranges";
import { labelForLimitKind } from "@/lib/metrics/labels";
import type { OverviewPanelProps } from "./types";

/**
 * Person Overview panel (Step 6.2): last 30 UTC days of plan-limit hits for
 * this person, gated on `metrics.read` in `OVERVIEW_PANELS`.
 */
export async function LimitHitsPanel({ userId, actor }: OverviewPanelProps) {
  const res = await loadPersonLimitHits(actor, userId);

  return (
    <section className="bg-card rounded-lg border p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Plan-limit hits (30d)</h2>
          <p className="text-muted-foreground text-xs">
            Daily limit hits in the last 30 UTC days.
          </p>
        </div>
        <Link
          href={`/operations/metrics?userId=${encodeURIComponent(userId)}`}
          className="text-primary text-xs font-medium hover:underline"
        >
          View in Metrics →
        </Link>
      </div>

      {!res.ok ? (
        <ErrorState
          title="Could not load plan-limit hits"
          message={res.error.message}
          requestId={res.error.requestId}
        />
      ) : res.data.items.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No plan-limit hits recorded in the last 30 days.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs tabular-nums">
            <span className="font-medium">
              {formatCount(res.data.totals.hits)}
            </span>{" "}
            hits across{" "}
            <span className="font-medium">
              {formatCount(res.data.totals.rows)}
            </span>{" "}
            daily rows.
          </p>
          <ul className="divide-y text-xs tabular-nums">
            {res.data.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1.5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground font-mono">
                    {item.day}
                  </span>
                  <StatusBadge tone="warning">
                    {labelForLimitKind(item.kind)}
                  </StatusBadge>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium">
                    {formatCount(item.count)} hits
                  </span>
                  <span className="text-muted-foreground">
                    <DateTime value={item.lastAt} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
