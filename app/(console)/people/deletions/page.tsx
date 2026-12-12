import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listDeletions, parseDeletionFilters } from "@/server/services/deletions";
import { loadActor } from "@/app/(console)/people/[userId]/load";
import { personPath } from "@/lib/routes/people";
import { cn } from "@/lib/utils";
import { DateTime, EmptyState, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { DeletionActionButton } from "@/components/people/deletion-action-button";
import type { DeletionStatus } from "@/lib/schemas/klecx/deletions";
import { isRestorable } from "@/lib/people/deletions";

export const metadata: Metadata = { title: "Deletions" };

const FILTERS: { label: string; status?: DeletionStatus }[] = [
  { label: "All" },
  { label: "Waiting", status: "pending" },
  { label: "Failed", status: "failed" },
  { label: "Erased", status: "purged" },
];

const STATUS_BADGE: Record<DeletionStatus, { label: string; tone: "neutral" | "danger" | "success" }> = {
  pending: { label: "Waiting", tone: "neutral" },
  failed: { label: "Erase failed", tone: "danger" },
  purged: { label: "Erased", tone: "success" },
};

/**
 * People → Deletions (guide Step 4.4, `ADMIN_CONSOLE.md` §18, `users.deletion`):
 * Klecx accounts that were deleted, with their erase date. **Restore** (on the
 * person's behalf, with the identity check) while the 30 days run and no erase
 * was attempted; **Erase now** (`users.erase`, step-up) for a verified
 * erasure request or after a failed erase. Ids only: open the person for more.
 */
export default async function DeletionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { access } = await requirePermission("users.deletion");
  const canErase = access.permissions.has("users.erase");
  const filters = parseDeletionFilters(await searchParams);
  const result = await klecxResult(async () => listDeletions(await loadActor(), filters));
  const items = result.data?.items ?? [];
  const hrefFor = (q: { status?: string; cursor?: string }) => {
    const qs = new URLSearchParams();
    if (q.status) qs.set("status", q.status);
    if (q.cursor) qs.set("cursor", q.cursor);
    return `/people/deletions${qs.size ? `?${qs}` : ""}`;
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Deletions"
        breadcrumbs={[{ label: "People", href: "/people" }, { label: "Deletions" }]}
        description="Accounts their owners deleted. Klecx erases each one 30 days after the request; until then it can be restored. A failed erase is retried by Klecx's daily job, or run again here."
      />

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const active = (filters.status ?? undefined) === f.status;
          return (
            <Link
              key={f.label}
              href={hrefFor({ status: f.status })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "rounded-md border px-3 py-1.5 text-sm",
                active ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-muted"
              )}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>

      {result.error ? (
        <KlecxErrorBox error={result.error} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No deletions"
          description={filters.status ? "No account deletion has this status." : "No account has been deleted."}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">Account deletions</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Klecx user id</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Status</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Deleted</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Erase date</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Erased / last attempt</th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((d) => {
                  const badge = STATUS_BADGE[d.status];
                  const restorable = isRestorable(d);
                  const erasable = d.status !== "purged" && canErase;
                  return (
                    <tr key={d.userId} className="border-t align-top">
                      <td className="px-3 py-2 font-mono text-xs">
                        <Link href={personPath(d.userId)} className="underline-offset-4 hover:underline">
                          {d.userId}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge tone={badge.tone} dot>
                          {badge.label}
                        </StatusBadge>
                        {d.lastErrorCode ? (
                          <div className="mt-1">
                            <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">{d.lastErrorCode}</code>
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        <DateTime value={d.requestedAt} />
                      </td>
                      <td className="px-3 py-2">
                        <DateTime value={d.purgeAfter} format="date" />
                      </td>
                      <td className="px-3 py-2">
                        {d.purgedAt ? (
                          <DateTime value={d.purgedAt} />
                        ) : d.lastAttemptAt ? (
                          <DateTime value={d.lastAttemptAt} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2 text-end">
                        <div className="flex flex-wrap justify-end gap-2">
                          {restorable ? (
                            <DeletionActionButton kind="restore" userId={d.userId} target={`Klecx account ${d.userId}`} />
                          ) : null}
                          {erasable ? (
                            <DeletionActionButton kind="erase" userId={d.userId} target={`Klecx account ${d.userId}`} />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {result.data?.nextCursor ? (
            <div className="mt-4 flex justify-end">
              <Link
                href={hrefFor({ status: filters.status, cursor: result.data.nextCursor })}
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
