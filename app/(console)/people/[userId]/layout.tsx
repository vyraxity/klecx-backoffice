import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listUserNotes } from "@/server/services/user-notes";
import { personTabsFor } from "@/lib/people/tabs";
import { PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { PersonStatusBadges } from "@/components/people/person-status";
import { PersonTabs } from "@/components/people/person-tabs";
import { NotesPanel } from "@/components/people/notes-panel";
import { loadActor, loadPerson } from "./load";

/**
 * A Klecx person (guide Step 4.1): header, the tabs this admin may open
 * (`lib/people/tabs.ts`) and the internal notes, on every tab. Each tab page
 * checks its own permission; the layout needs one of the tabs' permissions.
 */
export default async function PersonLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ userId: string }>;
}) {
  const { access } = await requirePermission(["users.read", "costs.accounts"]);
  const { userId: raw } = await params;
  const userId = decodeURIComponent(raw);
  const canRead = access.permissions.has("users.read");
  const actor = await loadActor();
  const [person, notes] = await Promise.all([
    canRead ? klecxResult(() => loadPerson(userId)) : null,
    listUserNotes(actor, userId),
  ]);
  const p = person?.data;
  const title = p ? (p.profile.name ?? p.profile.email) : `Person ${userId}`;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title={title}
        breadcrumbs={
          canRead
            ? [{ label: "People", href: "/people" }, { label: title }]
            : undefined
        }
        description={
          p
            ? [
                p.profile.name ? p.profile.email : null,
                p.profile.username ? `@${p.profile.username}` : null,
              ]
                .filter(Boolean)
                .join(" · ") || undefined
            : undefined
        }
        badge={
          p ? (
            <PersonStatusBadges
              status={{
                deleted: p.state.deletedAt !== null,
                suspended: p.state.suspendedAt !== null,
                creditsFrozen: p.state.creditsFrozenAt !== null,
                disputed: p.subscription?.status === "DISPUTED",
              }}
            />
          ) : undefined
        }
      />
      <p className="text-muted-foreground -mt-2 mb-4 font-mono text-xs">
        Klecx user id: {userId}
      </p>
      {person?.error ? <KlecxErrorBox error={person.error} /> : null}
      <PersonTabs
        tabs={personTabsFor(userId, access.permissions).map(
          ({ tab, label, href }) => ({ tab, label, href })
        )}
      />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">{children}</div>
        {notes ? (
          <NotesPanel
            userId={userId}
            notes={notes}
            canWrite={access.permissions.has("support.manage")}
          />
        ) : null}
      </div>
    </div>
  );
}
