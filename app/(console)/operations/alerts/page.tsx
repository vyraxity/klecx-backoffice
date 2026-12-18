import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listAlerts, type AlertInbox } from "@/server/services/alerts";
import { getAlertKind, resolveAlertLinks } from "@/lib/alerts/kinds";
import { ALERT_STATES, ALERT_STATE_LABELS, type AlertState } from "@/lib/schemas/klecx/alerts";
import { DateTime, EmptyState, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { AlertActionButton } from "@/components/alerts/alert-action-button";
import { AlertToolButton } from "@/components/alerts/alert-tool-button";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Alerts" };

type Alert = AlertInbox["items"][number];

const EMPTY: Record<AlertState, { title: string; description: string }> = {
  open: { title: "Nothing needs attention", description: "No alert is firing without someone on it." },
  acknowledged: { title: "Nothing acknowledged", description: "Alerts someone is working on show here while they keep firing." },
  snoozed: { title: "Nothing snoozed", description: "Snoozed alerts aren't emailed until the snooze ends." },
  cleared: { title: "Nothing cleared yet", description: "Alerts that stopped firing show here." },
};

function stateHref(state: AlertState, cursor?: string) {
  const qs = new URLSearchParams({ ...(state !== "open" ? { state } : {}), ...(cursor ? { cursor } : {}) });
  const s = qs.toString();
  return s ? `/operations/alerts?${s}` : "/operations/alerts";
}

/**
 * Operations → **Alerts** (guide Step 6.3, `ADMIN_CONSOLE.md` §21,
 * `alerts.read`): what Klecx's monitoring checks found, by state. Acknowledge,
 * snooze, run the checks now and send a test error need `alerts.manage`.
 * Links come from the alert registry (`lib/alerts/kinds.ts`), filtered by the
 * admin's permissions.
 */
export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ state?: string; cursor?: string }> }) {
  const { access } = await requirePermission("alerts.read");
  const { state: rawState, cursor } = await searchParams;
  const state: AlertState = (ALERT_STATES as readonly string[]).includes(rawState ?? "") ? (rawState as AlertState) : "open";
  const actor = await actorFor();
  const res = await klecxResult(() => listAlerts(actor, { state, cursor }));
  const canManage = access.permissions.has("alerts.manage");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Alerts"
        description="What Klecx's monitoring checks found (hourly, and on demand). Klecx emails new alerts; acknowledge one you're on, or snooze it, to stop the emails."
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Link href="/operations/alerts/thresholds" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Thresholds
            </Link>
            {canManage ? <AlertToolButton kind="run" /> : null}
            {canManage ? <AlertToolButton kind="test_error" /> : null}
          </div>
        }
      />
      <nav aria-label="Alert state" className="flex flex-wrap gap-2">
        {ALERT_STATES.map((s) => (
          <Link
            key={s}
            href={stateHref(s)}
            aria-current={state === s ? "page" : undefined}
            className={buttonVariants({ variant: state === s ? "default" : "outline", size: "sm" })}
          >
            {ALERT_STATE_LABELS[s]}
            {res.data ? ` (${res.data.counts[s].toLocaleString("en-US")})` : ""}
          </Link>
        ))}
      </nav>
      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : res.data.items.length === 0 ? (
        <EmptyState title={EMPTY[state].title} description={EMPTY[state].description} />
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {res.data.items.map((a) => (
              <li key={a.id}>
                <AlertCard alert={a} permissions={access.permissions} canManage={canManage} />
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            {cursor ? (
              <Link href={stateHref(state)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                First page
              </Link>
            ) : null}
            {res.data.nextCursor ? (
              <Link href={stateHref(state, res.data.nextCursor)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Next page
              </Link>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function AlertCard({ alert: a, permissions, canManage }: { alert: Alert; permissions: ReadonlySet<string>; canManage: boolean }) {
  const def = getAlertKind(a.key) ?? getAlertKind(a.kind);
  const label = def?.label ?? a.kind;
  const links = resolveAlertLinks(a.key, a.values, permissions);
  const values = Object.entries(a.values);
  const target = `${label} (${a.key})`;
  return (
    <article aria-labelledby={`alert-${a.id}`} className="bg-card flex flex-col gap-3 rounded-lg border p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id={`alert-${a.id}`} className="text-sm font-semibold">
            {label}
          </h2>
          {def ? <p className="text-muted-foreground text-sm">{def.description}</p> : null}
          <p className="text-muted-foreground font-mono text-xs">{a.key}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          <StatusBadge tone={a.severity === "critical" ? "danger" : "warning"} dot>
            {a.severity === "critical" ? "Critical" : "Warning"}
          </StatusBadge>
          <StatusBadge tone={a.state === "open" ? "danger" : a.state === "cleared" ? "success" : "neutral"}>
            {ALERT_STATE_LABELS[a.state]}
          </StatusBadge>
        </div>
      </header>

      {values.length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
          {values.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-mono">{typeof v === "number" ? v.toLocaleString("en-US") : v}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <p className="text-muted-foreground text-xs">
        First seen <DateTime value={a.firstSeenAt} /> · last seen <DateTime value={a.lastSeenAt} /> · seen{" "}
        {a.occurrences.toLocaleString("en-US")} time{a.occurrences === 1 ? "" : "s"}
        {a.lastSentAt ? (
          <>
            {" "}
            · last emailed <DateTime value={a.lastSentAt} />
          </>
        ) : (
          " · not emailed"
        )}
        {a.clearedAt ? (
          <>
            {" "}
            · cleared <DateTime value={a.clearedAt} />
          </>
        ) : null}
      </p>

      {a.acknowledgedAt ? (
        <p className="text-sm">
          Acknowledged <DateTime value={a.acknowledgedAt} /> by {a.acknowledgedByName ?? a.acknowledgedByAdminId ?? "an admin"}
          {a.ackNote ? <span className="text-muted-foreground"> · {a.ackNote}</span> : null}
        </p>
      ) : null}
      {a.snoozedUntil && a.state === "snoozed" ? (
        <p className="text-sm">
          Snoozed until <DateTime value={a.snoozedUntil} /> by {a.snoozedByName ?? a.snoozedByAdminId ?? "an admin"}
          {a.snoozeReason ? <span className="text-muted-foreground"> · {a.snoozeReason}</span> : null}
        </p>
      ) : null}

      {links.length || canManage ? (
        <div className="flex flex-wrap items-start gap-2">
          {canManage && (a.state === "open" || (a.state === "snoozed" && !a.acknowledgedAt && !a.clearedAt)) ? (
            <AlertActionButton kind="acknowledge" alertId={a.id} alertKey={a.key} target={target} />
          ) : null}
          {canManage ? <AlertActionButton kind="snooze" alertId={a.id} alertKey={a.key} target={target} /> : null}
          {links.map((l) => (
            <Link key={`${l.href}-${l.label}`} href={l.href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
              {l.label}
            </Link>
          ))}
        </div>
      ) : null}
    </article>
  );
}
