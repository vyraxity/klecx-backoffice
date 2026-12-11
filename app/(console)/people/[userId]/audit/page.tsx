import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getPersonHistory } from "@/server/services/people";
import { personPath } from "@/lib/routes/people";
import { DateTime, EmptyState, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { loadActor, loadPerson } from "../load";

export const metadata: Metadata = { title: "Person history" };

/**
 * Person → History (guide Step 4.1, `users.read`): Klecx's `audit_logs` for
 * the person (what they did, what admins did to them) and the backoffice's
 * audit rows about them (views, IP reveals, notes, actions), merged by date.
 */
export default async function PersonHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ k?: string; b?: string }>;
}) {
  await requirePermission("users.read");
  const userId = decodeURIComponent((await params).userId);
  const { k, b } = await searchParams;
  // Counts as a view of the person (audited once per request with users.pii).
  const person = await klecxResult(() => loadPerson(userId));
  if (!person.data) return null;
  const actor = await loadActor();
  const page = await klecxResult(() =>
    getPersonHistory(actor, userId, { k, b })
  );
  if (page.error) return <KlecxErrorBox error={page.error} />;
  const { items, next } = page.data;

  return (
    <section aria-labelledby="history-heading">
      <h2 id="history-heading" className="mb-3 font-medium">
        History
      </h2>
      {items.length === 0 ? (
        <EmptyState title="Nothing recorded" />
      ) : (
        <ol className="divide-y rounded-lg border">
          {items.map((it) => (
            <li
              key={`${it.source}-${it.entry.id}`}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm"
            >
              <span className="text-muted-foreground w-44 shrink-0">
                <DateTime value={it.at} />
              </span>
              <StatusBadge tone={it.source === "klecx" ? "info" : "neutral"}>
                {it.source === "klecx" ? "Klecx" : "Backoffice"}
              </StatusBadge>
              <span className="font-mono text-xs">{it.entry.action}</span>
              {it.source === "klecx" ? (
                <span className="text-muted-foreground">
                  {it.entry.actorType === "ADMIN"
                    ? `by ${it.entry.adminEmail ?? "an admin"}`
                    : it.entry.actorType === "SYSTEM"
                      ? "by the system"
                      : it.entry.actorUserId === userId
                        ? "by the person"
                        : `by user ${it.entry.actorUserId ?? "?"}`}
                </span>
              ) : (
                <span className="text-muted-foreground">
                  by {it.entry.adminName ?? "the system"}
                  {it.entry.result !== "ok" ? ` (${it.entry.result})` : ""}
                </span>
              )}
              {it.entry.reason ? (
                <span className="w-full text-xs break-words">
                  Reason: {it.entry.reason}
                </span>
              ) : null}
              {it.source === "klecx" && Object.keys(it.entry.ids).length ? (
                <span className="text-muted-foreground w-full font-mono text-xs break-all">
                  {Object.entries(it.entry.ids)
                    .map(([key, v]) => `${key}=${v}`)
                    .join(" ")}
                </span>
              ) : null}
              {it.source === "backoffice" && it.entry.approvalId ? (
                <span className="text-muted-foreground w-full font-mono text-xs">
                  approvalId={it.entry.approvalId}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4 flex gap-4 text-sm">
        {k !== undefined || b !== undefined ? (
          <Link
            href={personPath(userId, "audit")}
            className="underline-offset-4 hover:underline"
          >
            Newest
          </Link>
        ) : null}
        {next ? (
          <Link
            href={`${personPath(userId, "audit")}?${new URLSearchParams(
              // null = that source starts from its newest; "" = it's done.
              Object.entries(next).filter(
                (e): e is [string, string] => e[1] !== null
              )
            ).toString()}`}
            className="underline-offset-4 hover:underline"
          >
            Older
          </Link>
        ) : null}
      </div>
    </section>
  );
}
