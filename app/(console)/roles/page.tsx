import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { listRoles } from "@/server/services/roles";
import { PageTitle, StatusPill } from "@/components/admin/page-header";
import { Can } from "@/components/permissions/can";

export const metadata: Metadata = { title: "Roles" };

/** Built-in roles (read-only) and custom roles (guide A3). */
export default async function RolesPage() {
  await requirePermission("admins.read");
  const roles = await listRoles();
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <PageTitle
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
        <table className="w-full text-sm">
          <thead className="text-muted-foreground border-b">
            <tr>
              <th className="px-3 py-2 text-start font-medium">Role</th>
              <th className="px-3 py-2 text-start font-medium">Permissions</th>
              <th className="px-3 py-2 text-start font-medium">Credit limit</th>
              <th className="px-3 py-2 text-start font-medium">Holders</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.id} className="border-b align-top last:border-0">
                <td className="px-3 py-2">
                  <Link
                    href={`/roles/${r.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {r.name}
                  </Link>{" "}
                  {r.builtIn ? (
                    <StatusPill>built-in</StatusPill>
                  ) : (
                    <StatusPill tone="good">custom</StatusPill>
                  )}
                  <div className="text-muted-foreground text-xs">
                    {r.description}
                  </div>
                </td>
                <td className="px-3 py-2">{r.permissions.length}</td>
                <td className="px-3 py-2">
                  {r.creditAdjustLimit === null
                    ? "—"
                    : `${r.creditAdjustLimit.toLocaleString("en")} per adjustment${
                        r.creditAdjustDailyLimit !== null
                          ? `, ${r.creditAdjustDailyLimit.toLocaleString("en")} per day`
                          : ""
                      }`}
                </td>
                <td className="px-3 py-2">{r.holders}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
