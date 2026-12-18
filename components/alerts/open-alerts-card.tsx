import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Actor } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listAlerts } from "@/server/services/alerts";
import { StatusBadge } from "@/components/shared";

/**
 * Overview card (guide Step 6.3, `alerts.read`): open alerts (firing, nobody
 * on them), how many are critical, linking to Operations → Alerts.
 */
export async function OpenAlertsCard({ actor }: { actor: Actor }) {
  const res = await klecxResult(() => listAlerts(actor, { state: "open", limit: 200 }));
  const open = res.data?.counts.open ?? null;
  const critical = res.data ? res.data.items.filter((a) => a.severity === "critical").length : 0;
  return (
    <section aria-labelledby="open-alerts-heading" className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div className="flex flex-col gap-1">
        <h2 id="open-alerts-heading" className="text-sm font-semibold">
          Open alerts
        </h2>
        {res.error ? (
          <p className="text-muted-foreground text-sm">Couldn&apos;t reach Klecx ({res.error.message}).</p>
        ) : (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge tone={open ? (critical ? "danger" : "warning") : "success"} dot>
              {open === 0 ? "None" : (open ?? 0).toLocaleString("en-US")}
            </StatusBadge>
            <span className="text-muted-foreground">
              {open ? `${critical.toLocaleString("en-US")} critical. Firing, nobody acknowledged them yet.` : "Nothing firing without someone on it."}
            </span>
          </p>
        )}
      </div>
      <Link
        href="/operations/alerts"
        className="hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
      >
        Open alerts
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Link>
    </section>
  );
}
