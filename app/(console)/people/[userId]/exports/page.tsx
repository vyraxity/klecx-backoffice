import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listExports } from "@/server/services/deletions";
import { formatBytes } from "@/lib/format/bytes";
import type { KlecxDataExport } from "@/lib/schemas/klecx/deletions";
import { DateTime, EmptyState, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { DeletionActionButton } from "@/components/people/deletion-action-button";
import { loadActor, loadPerson } from "../load";

export const metadata: Metadata = { title: "Person exports" };

const STATUS: Record<KlecxDataExport["status"], { label: string; tone: "neutral" | "success" | "danger" | "info" }> = {
  PENDING: { label: "Building", tone: "info" },
  READY: { label: "Ready", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "neutral" },
};

/**
 * The person's **Exports** tab (guide Step 4.4, `ADMIN_CONSOLE.md` §19,
 * `exports.manage`): their "Download your data" exports with status, size and
 * how many files were included or left out (over 100 MB). No links: only the
 * person can download their export. **Re-run** a failed one; **Allow one
 * more** lets their next request skip the one-per-day limit once.
 */
export default async function PersonExportsPage({ params }: { params: Promise<{ userId: string }> }) {
  const { access } = await requirePermission("exports.manage");
  const userId = decodeURIComponent((await params).userId);
  const actor = await loadActor();
  const [res, person] = await Promise.all([
    klecxResult(() => listExports(actor, userId)),
    // The account page (to hide the buttons for a deleted account) needs users.read.
    access.permissions.has("users.read") ? klecxResult(() => loadPerson(userId)) : Promise.resolve(null),
  ]);
  if (res.error) return <KlecxErrorBox error={res.error} />;
  const data = res.data!;
  const deleted = Boolean(person?.data?.state.deletedAt);
  const target = `Klecx account ${userId}`;

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="exports-limit" className="bg-card flex flex-wrap items-start justify-between gap-3 rounded-lg border p-4">
        <div className="flex flex-col gap-1 text-sm">
          <h2 id="exports-limit" className="font-medium">
            One export per day
          </h2>
          <p className="text-muted-foreground">
            {data.nextAllowedAt ? (
              <>
                Next request possible <DateTime value={data.nextAllowedAt} />.
              </>
            ) : (
              "The person can request an export now."
            )}{" "}
            {data.extraAllowed ? "One extra request is allowed (not used yet)." : null}
          </p>
        </div>
        {!deleted && !data.extraAllowed && data.nextAllowedAt ? (
          <DeletionActionButton kind="allow_extra_export" userId={userId} target={target} />
        ) : null}
      </section>

      {data.exports.length === 0 ? (
        <EmptyState title="No exports" description="This person hasn't requested a copy of their data." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">Data exports, newest first</caption>
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-medium">Requested</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">Status</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">Size</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">Files included</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">Left out</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">Finished</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">Download until</th>
                <th scope="col" className="px-3 py-2 text-end font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.exports.map((e) => (
                <tr key={e.id} className="border-t align-top">
                  <td className="px-3 py-2">
                    <DateTime value={e.createdAt} />
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge tone={STATUS[e.status].tone} dot>
                      {STATUS[e.status].label}
                    </StatusBadge>
                    {e.errorCode ? (
                      <div className="mt-1">
                        <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">{e.errorCode}</code>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums">{formatBytes(e.bytes)}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{e.filesIncluded}</td>
                  <td className="px-3 py-2 text-end tabular-nums">{e.filesSkipped}</td>
                  <td className="px-3 py-2">{e.finishedAt ? <DateTime value={e.finishedAt} /> : "—"}</td>
                  <td className="px-3 py-2">{e.expiresAt ? <DateTime value={e.expiresAt} /> : "—"}</td>
                  <td className="px-3 py-2 text-end">
                    {e.status === "FAILED" && !deleted ? (
                      <DeletionActionButton kind="rerun_export" userId={userId} exportId={e.id} target={`Export ${e.id} of ${target}`} />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
