import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { listRoles } from "@/server/services/roles";
import { Credits, PageHeader, StatusBadge } from "@/components/shared";
import { Can } from "@/components/permissions/can";

export const metadata: Metadata = { title: "Roles" };

/** Built-in roles (read-only) and custom roles (guide A3). */
export default async function RolesPage() {
  await requirePermission("admins.read");
  const roles = await listRoles();
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Roles"
        description="A role is a set of permissions. Someone with several roles has all of their permissions, and the highest credit limit."
        actions={
          <Can permission="admins.manage">
            <Link
              href="/roles/new"
              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 items-center rounded-md px-4 text-sm font-medium"
            >
              New custom role
            </Link>
          </Can>
        }
      />
      <div className="bg-card overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm">
          <thead className="text-muted-foreground bg-muted/40 border-b">
            <tr>
              <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
                Role
              </th>
              <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
                Permissions
              </th>
              <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
                Credit limit
              </th>
              <th scope="col" className="px-3 py-2.5 text-start text-xs font-medium">
                Holders
              </th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr
                key={r.id}
                className="hover:bg-muted/30 border-b align-top transition-colors last:border-0"
              >
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/roles/${r.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {r.name}
                    </Link>
                    {r.builtIn ? (
                      <StatusBadge>built-in</StatusBadge>
                    ) : (
                      <StatusBadge tone="success">custom</StatusBadge>
                    )}
                  </div>
                  <div className="text-muted-foreground mt-0.5 text-xs">
                    {r.description}
                  </div>
                </td>
                <td className="px-3 py-2.5 tabular-nums">
                  {r.permissions.length}
                </td>
                <td className="px-3 py-2.5">
                  {r.creditAdjustLimit === null ? (
                    "—"
                  ) : (
                    <>
                      <Credits amount={r.creditAdjustLimit} /> per adjustment
                      {r.creditAdjustDailyLimit !== null ? (
                        <>
                          , <Credits amount={r.creditAdjustDailyLimit} /> per
                          day
                        </>
                      ) : null}
                    </>
                  )}
                </td>
                <td className="px-3 py-2.5 tabular-nums">{r.holders}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
