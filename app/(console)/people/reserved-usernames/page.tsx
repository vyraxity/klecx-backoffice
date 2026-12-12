import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listReservedUsernames } from "@/server/services/account-actions";
import { loadActor } from "@/app/(console)/people/[userId]/load";
import { personPath } from "@/lib/routes/people";
import { DateTime, EmptyState, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { RenameUsernameButton } from "@/components/people/rename-username-button";

export const metadata: Metadata = { title: "Reserved usernames" };

/**
 * People → Reserved usernames (guide Step 4.2, `ADMIN_CONSOLE.md` §24,
 * `users.read`): Klecx accounts whose username is a name now kept for group
 * mentions (`@all`, `@team`, role names…), so nobody can mention them by
 * name. Rename (with `users.profile`) gives them another username and emails
 * them; it doesn't use up their own change.
 */
export default async function ReservedUsernamesPage() {
  const { access } = await requirePermission("users.read");
  const canRename = access.permissions.has("users.profile");
  const result = await klecxResult(async () =>
    listReservedUsernames(await loadActor())
  );
  const items = result.data?.items ?? [];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Reserved usernames"
        breadcrumbs={[
          { label: "People", href: "/people" },
          { label: "Reserved usernames" },
        ]}
        description="Accounts that took a username before it was reserved for group mentions. They can't be mentioned by name (for example @all now means everyone in a workspace). Rename them, or ask them to choose another username in Settings → Profile."
      />
      {result.error ? (
        <KlecxErrorBox error={result.error} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No conflicts"
          description={`No account uses one of the ${result.data!.checked} reserved names.`}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Accounts using a reserved username
            </caption>
            <thead className="bg-muted/50 text-start">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  Username
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  Reserved name
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  Klecx user id
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  Joined
                </th>
                {canRename ? (
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {items.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="px-3 py-2 font-medium">
                    {u.username ? `@${u.username}` : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
                      {u.reservedName}
                    </code>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    <Link
                      href={personPath(u.id)}
                      className="underline-offset-4 hover:underline"
                    >
                      {u.id}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <DateTime value={u.createdAt} format="date" />
                  </td>
                  {canRename ? (
                    <td className="px-3 py-2 text-end">
                      <RenameUsernameButton
                        userId={u.id}
                        target={`${u.username ? `@${u.username}` : u.id} · ${u.id}`}
                      />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
