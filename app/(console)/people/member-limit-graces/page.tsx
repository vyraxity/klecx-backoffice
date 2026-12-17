import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import {
  listMemberLimitGraces,
  parseMemberLimitGraceFilters,
} from "@/server/services/member-limit-graces";
import { loadActor } from "@/app/(console)/people/[userId]/load";
import { personPath } from "@/lib/routes/people";
import { cn } from "@/lib/utils";
import { DateTime, EmptyState, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { MemberLimitGraceActionButton } from "@/components/people/member-limit-grace-action-button";
import type { MemberLimitGraceState } from "@/lib/schemas/klecx/member-limit-graces";

export const metadata: Metadata = { title: "Over collaborator limit" };

const PLAN_LABELS: Record<"FREE" | "LITE" | "STANDARD" | "PRO", string> = {
  FREE: "Free",
  LITE: "Lite",
  STANDARD: "Standard",
  PRO: "Pro",
};

/** Restore applies once the grace was enforced, or when the owner is back within the limit. */
function canRestore(g: { state: MemberLimitGraceState; collaborators: number; currentLimit: number }) {
  return g.state === "enforced" || g.collaborators <= g.currentLimit;
}

/**
 * People → Over collaborator limit (guide Step 4.6, `ADMIN_CONSOLE.md` §8,
 * `users.read`): owners with an active or enforced collaborator-limit grace
 * period, their plan, collaborators vs limit, grace end date and suspended
 * members count. Extend and Restore need `collaborators.manage`.
 */
export default async function MemberLimitGracesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { access } = await requirePermission("users.read");
  const canManage = access.permissions.has("collaborators.manage");
  const filters = parseMemberLimitGraceFilters(await searchParams);
  const result = await klecxResult(async () =>
    listMemberLimitGraces(await loadActor(), filters)
  );
  const items = result.data?.items ?? [];
  const counts = result.data?.counts ?? { active: 0, enforced: 0 };
  const totalCount = counts.active + counts.enforced;

  const filterTabs: {
    label: string;
    state?: MemberLimitGraceState;
    count: number;
  }[] = [
    { label: "All", count: totalCount },
    { label: "Active", state: "active", count: counts.active },
    { label: "Enforced", state: "enforced", count: counts.enforced },
  ];

  const hrefFor = (q: { state?: MemberLimitGraceState; cursor?: string }) => {
    const qs = new URLSearchParams();
    if (q.state) qs.set("state", q.state);
    if (q.cursor) qs.set("cursor", q.cursor);
    return `/people/member-limit-graces${qs.size ? `?${qs}` : ""}`;
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Over collaborator limit"
        breadcrumbs={[
          { label: "People", href: "/people" },
          { label: "Over collaborator limit" },
        ]}
        description="Owners whose plan dropped below their collaborator count. Active graces suspend excess collaborators when the grace ends; Restore un-suspends members within the owner's current plan limit."
      />

      <nav aria-label="Filter by state" className="mb-4 flex flex-wrap gap-2">
        {filterTabs.map((tab) => {
          const active = (filters.state ?? undefined) === tab.state;
          return (
            <Link
              key={tab.label}
              href={hrefFor({ state: tab.state })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md border px-3 py-1.5 text-sm",
                active
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card hover:bg-muted"
              )}
            >
              {tab.label}
              {result.data ? (
                <span className="ms-1.5 text-xs opacity-80">{tab.count}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {result.error ? (
        <KlecxErrorBox error={result.error} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No collaborator-limit grace periods"
          description={
            filters.state === "active"
              ? "No owner currently has an active grace period."
              : filters.state === "enforced"
                ? "No owner currently has an enforced grace period."
                : "No owner is currently over their collaborator limit."
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">
                Owners over their collaborator limit
              </caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    Owner
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    Plan
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    Collaborators / limit
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    State
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    Grace end
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    Suspended members
                  </th>
                  {canManage ? (
                    <th scope="col" className="px-3 py-2 text-end font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {items.map((g) => {
                  const targetLabel = g.ownerName
                    ? `${g.ownerName} (${g.ownerEmail})`
                    : `${g.ownerEmail} (${g.ownerId})`;
                  return (
                    <tr key={g.id} className="border-t align-top">
                      <td className="px-3 py-2">
                        <Link
                          href={personPath(g.ownerId)}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {g.ownerName ?? g.ownerEmail}
                        </Link>
                        {g.ownerName ? (
                          <div className="text-muted-foreground text-xs">
                            {g.ownerEmail}
                          </div>
                        ) : null}
                        <div className="text-muted-foreground font-mono text-xs">
                          {g.ownerId}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge tone="neutral">
                          {PLAN_LABELS[g.plan]}
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        <span className="font-medium">
                          {g.collaborators} / {g.limit}
                        </span>
                        {g.currentLimit !== g.limit ? (
                          <div className="text-muted-foreground text-xs">
                            Current plan allows {g.currentLimit}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        {g.state === "active" ? (
                          <StatusBadge tone="warning" dot>
                            Active
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral" dot>
                            Enforced
                          </StatusBadge>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <DateTime value={g.graceEndsAt} />
                        {g.enforcedAt ? (
                          <div className="text-muted-foreground text-xs">
                            Enforced <DateTime value={g.enforcedAt} />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 text-end tabular-nums">
                        {g.suspendedMembersCount}
                      </td>
                      {canManage ? (
                        <td className="px-3 py-2 text-end">
                          <div className="flex flex-wrap justify-end gap-2">
                            {g.state === "active" ? (
                              <MemberLimitGraceActionButton
                                kind="extend"
                                userId={g.ownerId}
                                target={targetLabel}
                              />
                            ) : null}
                            {/* Restoring deletes the grace, so Klecx refuses it while
                                the grace runs and the owner is still over the limit. */}
                            {canRestore(g) ? (
                              <MemberLimitGraceActionButton
                                kind="restore"
                                userId={g.ownerId}
                                target={targetLabel}
                              />
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {result.data?.nextCursor ? (
            <div className="mt-4 flex justify-end">
              <Link
                href={hrefFor({
                  state: filters.state,
                  cursor: result.data.nextCursor,
                })}
                className="bg-card hover:bg-muted rounded-md border px-3 py-1.5 text-sm"
              >
                Next page
              </Link>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
