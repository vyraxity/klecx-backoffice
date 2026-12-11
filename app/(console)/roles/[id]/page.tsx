import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasPermission, requirePermission } from "@/server/authz/permissions";
import { canGrant, getRole } from "@/server/services/roles";
import { listAdmins } from "@/server/services/admins";
import { Credits, PageHeader, StatusBadge } from "@/components/shared";
import { RoleForm } from "@/components/admin/role-form";
import { PERMISSION_AREAS, PERMISSIONS } from "@/lib/permissions/catalog";

export const metadata: Metadata = { title: "Role" };

export default async function RolePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { access } = await requirePermission("admins.read");
  const role = await getRole(id);
  if (!role) notFound();
  const holders = (await listAdmins()).filter(
    (a) => a.status !== "INVITED" && a.roles.some((r) => r.id === role.id)
  );
  const editable =
    !role.builtIn &&
    hasPermission(access, "admins.manage") &&
    canGrant(access, role);
  const has = new Set<string>(role.permissions);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        breadcrumbs={[
          { label: "Roles", href: "/roles" },
          { label: role.name },
        ]}
        title={role.name}
        description={role.description || undefined}
        badge={
          role.builtIn ? (
            <StatusBadge>built-in</StatusBadge>
          ) : (
            <StatusBadge tone="success">custom</StatusBadge>
          )
        }
      />
      <p className="mb-6 text-sm">
        <code className="text-muted-foreground text-xs">{role.key}</code>
      </p>

      {editable ? (
        <RoleForm
          roleId={role.id}
          held={[...access.permissions]}
          initial={{
            name: role.name,
            description: role.description,
            permissions: role.permissions,
            creditAdjustLimit: role.creditAdjustLimit,
            creditAdjustDailyLimit: role.creditAdjustDailyLimit,
          }}
        />
      ) : (
        <>
          {!role.builtIn && hasPermission(access, "admins.manage") ? (
            <p className="bg-muted mb-4 rounded-lg border p-3 text-sm">
              This role has permissions or credit limits you don&apos;t have, so
              you can&apos;t edit it.
            </p>
          ) : role.builtIn ? (
            <p className="text-muted-foreground mb-4 text-sm">
              Built-in roles can&apos;t be edited.
            </p>
          ) : null}
          <p className="mb-4 text-sm">
            Credit adjustments without approval:{" "}
            {role.creditAdjustLimit === null ? (
              "none"
            ) : (
              <>
                <Credits amount={role.creditAdjustLimit} /> per adjustment
                {role.creditAdjustDailyLimit !== null ? (
                  <>
                    , <Credits amount={role.creditAdjustDailyLimit} /> per day
                  </>
                ) : null}
              </>
            )}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {PERMISSION_AREAS.map((area) => {
              const inArea = PERMISSIONS.filter((p) => p.area === area);
              return (
                <section key={area} className="bg-card rounded-lg border p-4">
                  <h2 className="text-sm font-semibold">{area}</h2>
                  <ul className="mt-2 flex flex-col gap-1 text-sm">
                    {inArea.map((p) => (
                      <li
                        key={p.key}
                        className={
                          has.has(p.key)
                            ? ""
                            : "text-muted-foreground line-through"
                        }
                      >
                        <span className="sr-only">
                          {has.has(p.key) ? "Included: " : "Not included: "}
                        </span>
                        {p.label} <code className="text-xs">{p.key}</code>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}

      <h2 className="mt-8 mb-2 text-sm font-semibold">Held by</h2>
      {holders.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nobody.</p>
      ) : (
        <ul className="text-sm">
          {holders.map((a) => (
            <li key={a.id}>
              <Link
                href={`/admins/${a.id}`}
                className="underline-offset-4 hover:underline"
              >
                {a.name || a.email}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
