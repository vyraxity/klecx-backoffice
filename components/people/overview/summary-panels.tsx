import Link from "next/link";
import { Credits, DateTime, KeyValue, StatusBadge } from "@/components/shared";
import { personPath } from "@/lib/routes/people";
import type { KlecxUserDetail } from "@/lib/schemas/klecx/users";
import type { OverviewPanelProps } from "./types";

const dt = (v: string | null, fallback = "—") =>
  v ? <DateTime value={v} /> : fallback;

/** Account: created, verified, role, last sign-in, sessions, sign-in methods. */
export function AccountPanel({ person: p }: OverviewPanelProps) {
  return (
    <KeyValue
      title="Account"
      columns={2}
      items={[
        { label: "Created", value: dt(p.createdAt) },
        {
          label: "Email verified",
          value: p.account.emailVerified ? "Yes" : "No",
        },
        { label: "Klecx role", value: p.account.role },
        {
          label: "Last sign-in",
          value: dt(p.account.lastSignInAt, "No session stored"),
        },
        { label: "Active sessions", value: p.account.activeSessions },
        {
          label: "Sign-in methods",
          value: p.signInMethods
            ? p.signInMethods.join(", ") || "None"
            : "Needs users.pii",
        },
      ]}
    />
  );
}

/** State: deletion, suspension, frozen credits, two-factor. */
export function StatePanel({ person: p }: OverviewPanelProps) {
  const s = p.state;
  return (
    <KeyValue
      title="State"
      columns={2}
      items={[
        {
          label: "Deleted",
          value: s.deletedAt ? (
            <span>
              <DateTime value={s.deletedAt} />
              {s.deletion ? (
                <span className="text-muted-foreground block text-xs">
                  {s.deletion.purgedAt ? (
                    <>
                      Erased <DateTime value={s.deletion.purgedAt} />
                    </>
                  ) : (
                    <>
                      Erased after <DateTime value={s.deletion.purgeAfter} />
                    </>
                  )}
                </span>
              ) : null}
            </span>
          ) : (
            "No"
          ),
        },
        {
          label: "Suspended",
          value: s.suspendedAt ? (
            <span>
              <DateTime value={s.suspendedAt} />
              {s.suspendedReason ? (
                <span className="text-muted-foreground block text-xs break-words">
                  {s.suspendedReason}
                </span>
              ) : null}
            </span>
          ) : (
            "No"
          ),
        },
        {
          label: "Credits frozen",
          value: s.creditsFrozenAt ? (
            <span>
              <DateTime value={s.creditsFrozenAt} />
              {s.creditsFrozenReason ? (
                <span className="text-muted-foreground block text-xs break-words">
                  {s.creditsFrozenReason}
                </span>
              ) : null}
            </span>
          ) : (
            "No"
          ),
        },
        {
          label: "Two-factor",
          value: s.twoFactorEnabled ? (
            s.twoFactorLockedUntil ? (
              <span>
                On, <StatusBadge tone="warning">locked</StatusBadge> until{" "}
                <DateTime value={s.twoFactorLockedUntil} format="time" />
              </span>
            ) : (
              "On"
            )
          ) : (
            "Off"
          ),
        },
      ]}
    />
  );
}

function subscriptionLabel(sub: NonNullable<KlecxUserDetail["subscription"]>) {
  return `${sub.plan} · ${sub.interval === "year" ? "yearly" : "monthly"} · ${sub.status}`;
}

/** Plan & credits: subscription summary, effective plan, balances. */
export function PlanPanel({ person: p }: OverviewPanelProps) {
  const sub = p.subscription;
  return (
    <KeyValue
      title="Plan and credits"
      columns={2}
      items={[
        {
          label: "Effective plan",
          value: (
            <span>
              {p.effectivePlan}
              {p.generationBlocked ? (
                <span className="ml-2">
                  <StatusBadge tone="danger">Generation blocked</StatusBadge>
                </span>
              ) : null}
            </span>
          ),
        },
        { label: "Subscription", value: sub ? subscriptionLabel(sub) : "None" },
        {
          label: "Current period",
          value: sub?.currentPeriodEnd ? (
            <span>
              {dt(sub.currentPeriodStart)} →{" "}
              <DateTime value={sub.currentPeriodEnd} />
              {sub.cancelAtPeriodEnd ? (
                <span className="text-muted-foreground block text-xs">
                  Ends at the period end (cancelled)
                </span>
              ) : null}
            </span>
          ) : (
            "—"
          ),
          hidden: !sub,
        },
        {
          label: "Creem customer id",
          value: sub?.providerCustomerId ?? "—",
          mono: true,
          hidden: !sub,
        },
        {
          label: "Creem subscription id",
          value: sub?.providerSubscriptionId ?? "—",
          mono: true,
          hidden: !sub,
        },
        {
          label: "Credits",
          value: p.credits ? (
            <span>
              <Credits amount={p.credits.total} />
              <span className="text-muted-foreground block text-xs">
                plan <Credits amount={p.credits.planBalance} showUnit={false} />{" "}
                + top-up{" "}
                <Credits amount={p.credits.topupBalance} showUnit={false} />
              </span>
            </span>
          ) : (
            "No credit account"
          ),
        },
        {
          label: "Current allowance",
          value: p.credits
            ? `${p.credits.allowancePlan}${p.credits.allowanceKey ? ` (${p.credits.allowanceKey})` : ""}`
            : "—",
          mono: true,
        },
      ]}
    />
  );
}

/** Counts and the collaborator grace period. */
export function CountsPanel({ person: p }: OverviewPanelProps) {
  const c = p.counts;
  const g = p.collaboratorGrace;
  return (
    <KeyValue
      title="Workspaces and collaborators"
      columns={2}
      items={[
        { label: "Own workspaces", value: c.ownedWorkspaces },
        { label: "Own projects", value: c.ownedProjects },
        {
          label: "Member of others'",
          value: `${c.workspaceMemberships} workspaces, ${c.projectMemberships} projects`,
        },
        {
          label: "Collaborators",
          value: `${c.collaborators} of ${c.collaboratorLimit} allowed`,
        },
        {
          label: "Collaborator grace",
          value: g ? (
            <span>
              {g.active ? (
                <StatusBadge tone="warning">Running</StatusBadge>
              ) : g.enforcedAt ? (
                "Enforced"
              ) : (
                "Ended"
              )}{" "}
              limit {g.limit}, until <DateTime value={g.graceEndsAt} />
            </span>
          ) : (
            "None"
          ),
        },
        { label: "Support tickets", value: c.supportTickets },
        { label: "Data exports", value: c.dataExports },
      ]}
    />
  );
}

/** The last audit entries in Klecx, with a link to the full history. */
export function RecentActivityPanel({ userId, person: p }: OverviewPanelProps) {
  return (
    <section
      aria-labelledby="recent-heading"
      className="bg-card rounded-lg border p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="recent-heading" className="font-medium">
          Recent activity
        </h2>
        <Link
          href={personPath(userId, "audit")}
          className="text-sm underline-offset-4 hover:underline"
        >
          Full history
        </Link>
      </div>
      {p.recentAudit.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nothing recorded yet.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {p.recentAudit.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-x-3">
              <span className="text-muted-foreground w-40 shrink-0">
                <DateTime value={e.createdAt} />
              </span>
              <span className="font-mono text-xs leading-5">{e.action}</span>
              <span className="text-muted-foreground">
                {e.actorType === "ADMIN"
                  ? `by ${e.adminEmail ?? "an admin"}`
                  : e.actorType === "SYSTEM"
                    ? "by the system"
                    : e.actorUserId === userId
                      ? "by the person"
                      : `by user ${e.actorUserId ?? "?"}`}
              </span>
              {e.reason ? (
                <span className="w-full text-xs break-words">
                  Reason: {e.reason}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
