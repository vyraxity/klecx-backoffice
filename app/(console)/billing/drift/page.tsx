import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listBillingDrifts, type BillingDriftList } from "@/server/services/billing-drifts";
import { personPath } from "@/lib/routes/people";
import { intervalLabel, planLabel, subscriptionStatusView } from "@/lib/billing/labels";
import {
  DRIFT_REASON_LABELS,
  DRIFT_RESOLUTION_LABELS,
  PROVIDER_STATUS_LABELS,
  type DriftState,
} from "@/lib/schemas/klecx/billing-drifts";
import { DateTime, EmptyState, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { DriftActionButton } from "@/components/billing/drift-action-button";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Drift" };

type Drift = BillingDriftList["items"][number];

/**
 * Billing → **Drift** (guide Step 5.5, `ADMIN_CONSOLE.md` §23,
 * `billing.read`): subscriptions Klecx's daily check found out of step with
 * Creem (usually a missed webhook), Klecx's side and Creem's side next to
 * each other. **Re-sync from Creem** and **Dismiss** need `billing.manage`;
 * re-sync never adds credits, so a missed payment links to the person's
 * Credits tab (Step 5.2).
 */
export default async function DriftPage({ searchParams }: { searchParams: Promise<{ state?: string; cursor?: string }> }) {
  const { access } = await requirePermission("billing.read");
  const { state: rawState, cursor } = await searchParams;
  const state: DriftState = rawState === "resolved" ? "resolved" : "open";
  const actor = await actorFor();
  const res = await klecxResult(() => listBillingDrifts(actor, { state, cursor }));
  const can = {
    manage: access.permissions.has("billing.manage"),
    people: access.permissions.has("users.read"),
    credits: access.permissions.has("credits.read"),
    adjust: access.permissions.has("credits.adjust"),
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Drift"
        description="Subscriptions whose state in Klecx differs from Creem's, found by Klecx's daily check (usually a missed webhook). Compare both sides, then re-sync from Creem or dismiss."
      />
      <nav aria-label="Drift state" className="flex gap-2">
        {(["open", "resolved"] as const).map((s) => (
          <Link
            key={s}
            href={s === "open" ? "/billing/drift" : "/billing/drift?state=resolved"}
            aria-current={state === s ? "page" : undefined}
            className={buttonVariants({ variant: state === s ? "default" : "outline", size: "sm" })}
          >
            {s === "open" ? "Open" : "Resolved"}
            {res.data ? ` (${res.data.counts[s].toLocaleString("en-US")})` : ""}
          </Link>
        ))}
      </nav>
      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : res.data.items.length === 0 ? (
        state === "open" ? (
          <EmptyState title="Everything is in step" description="Klecx's daily check found no subscription that differs from Creem." />
        ) : (
          <EmptyState title="Nothing resolved yet" description="Re-synced, dismissed and self-corrected differences show here." />
        )
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {res.data.items.map((d) => (
              <li key={d.id}>
                <DriftCard drift={d} can={can} />
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            {cursor ? (
              <Link
                href={state === "open" ? "/billing/drift" : "/billing/drift?state=resolved"}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                First page
              </Link>
            ) : null}
            {res.data.nextCursor ? (
              <Link
                href={`/billing/drift?${new URLSearchParams({ ...(state === "resolved" ? { state } : {}), cursor: res.data.nextCursor })}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Next page
              </Link>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function DriftCard({ drift: d, can }: { drift: Drift; can: { manage: boolean; people: boolean; credits: boolean; adjust: boolean } }) {
  const reasons = new Set(d.reasons);
  const providerStatus = d.provider.status === null ? "Not found" : (PROVIDER_STATUS_LABELS[d.provider.status] ?? d.provider.status);
  const local = subscriptionStatusView(d.local.status);
  const now = d.current ? subscriptionStatusView(d.current.status) : null;
  const rows: { field: string; reason: string[]; local: React.ReactNode; provider: React.ReactNode; now: React.ReactNode }[] = [
    {
      field: "Status",
      reason: ["status"],
      local: <StatusBadge tone={local.tone}>{local.label}</StatusBadge>,
      provider: providerStatus,
      now: now ? <StatusBadge tone={now.tone}>{now.label}</StatusBadge> : "—",
    },
    {
      field: "Ends at period end",
      reason: ["scheduled_cancel", "cancel_flag"],
      local: d.local.cancelAtPeriodEnd ? "Yes" : "No",
      provider: d.provider.status === "scheduled_cancel" ? "Yes" : d.provider.status === "active" ? "No" : "—",
      now: d.current ? (d.current.cancelAtPeriodEnd ? "Yes" : "No") : "—",
    },
    {
      field: "Period ends",
      reason: ["period_end"],
      local: d.local.currentPeriodEnd ? <DateTime value={d.local.currentPeriodEnd} /> : "—",
      provider: d.provider.currentPeriodEnd ? <DateTime value={d.provider.currentPeriodEnd} /> : "—",
      now: d.current?.currentPeriodEnd ? <DateTime value={d.current.currentPeriodEnd} /> : "—",
    },
    {
      field: "Plan",
      reason: ["plan"],
      local: `${planLabel(d.local.plan)} · ${intervalLabel(d.local.interval)}`,
      provider: d.provider.plan ? `${planLabel(d.provider.plan)} · ${intervalLabel(d.provider.interval ?? "month")}` : "—",
      now: d.current ? `${planLabel(d.current.plan)} · ${intervalLabel(d.current.interval)}` : "—",
    },
  ];
  const target = `Klecx account ${d.userId}, Creem subscription ${d.providerSubscriptionId}`;

  return (
    <article aria-labelledby={`drift-${d.id}`} className="bg-card flex flex-col gap-3 rounded-lg border p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id={`drift-${d.id}`} className="font-mono text-sm">
            {can.people ? (
              <Link href={personPath(d.userId, "billing")} className="underline underline-offset-2">
                {d.userId}
              </Link>
            ) : (
              d.userId
            )}
          </h2>
          <p className="text-muted-foreground text-xs">
            Creem subscription <span className="font-mono">{d.providerSubscriptionId}</span> · found <DateTime value={d.detectedAt} /> · last
            seen <DateTime value={d.lastSeenAt} />
          </p>
        </div>
        <ul className="flex flex-wrap gap-1" aria-label="Differences">
          {d.reasons.map((r) => (
            <li key={r}>
              <StatusBadge tone="warning">{DRIFT_REASON_LABELS[r]?.label ?? r}</StatusBadge>
            </li>
          ))}
        </ul>
      </header>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <caption className="sr-only">Klecx and Creem side by side</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                <span className="sr-only">Field</span>
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">Klecx (when found)</th>
              <th scope="col" className="px-3 py-2 text-start font-medium">Creem (when found)</th>
              <th scope="col" className="px-3 py-2 text-start font-medium">Klecx now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const differs = row.reason.some((r) => reasons.has(r));
              return (
                <tr key={row.field} className={cn("border-t", differs && "bg-warning/10")}>
                  <th scope="row" className="px-3 py-2 text-start font-medium">
                    {row.field}
                    {differs ? <span className="sr-only"> (differs)</span> : null}
                  </th>
                  <td className="px-3 py-2">{row.local}</td>
                  <td className="px-3 py-2">{row.provider}</td>
                  <td className="px-3 py-2">{row.now}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="text-muted-foreground flex list-disc flex-col gap-0.5 ps-5 text-xs">
        {d.reasons.map((r) => (DRIFT_REASON_LABELS[r] ? <li key={r}>{DRIFT_REASON_LABELS[r].help}</li> : null))}
      </ul>

      {d.resolvedAt ? (
        <p className="text-sm">
          {DRIFT_RESOLUTION_LABELS[d.resolution ?? ""] ?? "Resolved"} <DateTime value={d.resolvedAt} />
          {d.resolution !== "cleared" ? ` by ${d.resolvedByName ?? d.resolvedByAdminId ?? "an admin"}` : ""}
          {d.resolveReason ? <span className="text-muted-foreground"> · {d.resolveReason}</span> : null}
        </p>
      ) : (
        <div className="flex flex-wrap items-start gap-2">
          {can.manage && d.actions.resync && !reasons.has("missing_at_provider") ? (
            <DriftActionButton kind="resync" driftId={d.id} userId={d.userId} target={target} />
          ) : null}
          {can.manage && d.actions.dismiss ? (
            <DriftActionButton kind="dismiss" driftId={d.id} userId={d.userId} target={target} />
          ) : null}
          {can.credits ? (
            <Link href={personPath(d.userId, "credits")} className={buttonVariants({ variant: "ghost", size: "sm" })}>
              {can.adjust ? "Adjust credits" : "Credits"}
            </Link>
          ) : null}
          {can.manage && !d.actions.resync ? (
            <p className="text-muted-foreground text-xs">
              Re-sync isn&apos;t possible: the person has another subscription now, or none. Dismiss it.
            </p>
          ) : null}
        </div>
      )}
    </article>
  );
}
