import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getAdminAccess,
  hasPermission,
  requirePermission,
} from "@/server/authz/permissions";
import { listAdmins } from "@/server/services/admins";
import { canGrant, listRoles } from "@/server/services/roles";
import { listAuditLog } from "@/server/services/audit-log";
import { PageTitle, StatusPill } from "@/components/admin/page-header";
import { AdminManagePanel } from "@/components/admin/admin-manage-panel";
import { AuditTable } from "@/components/admin/audit-table";
import { formatUtc } from "@/lib/format/date";
import { includesAll, OWNER_ROLE_KEY } from "@/lib/permissions/catalog";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { admin: viewer, access } = await requirePermission("admins.read");
  const target = (await listAdmins()).find((a) => a.id === id);
  if (!target) notFound();
  const targetAccess = await getAdminAccess(target.id);

  const isSelf = target.id === viewer.id;
  const isOwner = targetAccess.isOwner;
  const outranked = !includesAll(access.permissions, targetAccess.permissions);
  const canManage =
    hasPermission(access, "admins.manage") && !isSelf && !isOwner && !outranked;
  const canOfferOwnership =
    access.isOwner &&
    !isSelf &&
    target.status === "ACTIVE" &&
    targetAccess.isAdminRole;
  const roles = (await listRoles())
    .filter((r) => r.key !== OWNER_ROLE_KEY)
    .map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      grantable: canGrant(access, r),
    }));
  const [about, by] = await Promise.all([
    listAuditLog({ targetType: "admin", targetId: target.id }),
    listAuditLog({ adminId: target.id }),
  ]);
  const label = target.name || target.email;

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <Link
        href="/admins"
        className="text-muted-foreground text-sm underline-offset-4 hover:underline"
      >
        ← Admins
      </Link>
      <PageTitle
        title={label}
        description={target.name ? target.email : undefined}
      />
      <dl className="mb-6 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            <StatusPill
              tone={
                target.status === "ACTIVE"
                  ? "good"
                  : target.status === "DISABLED"
                    ? "bad"
                    : "warn"
              }
            >
              {target.status.toLowerCase()}
            </StatusPill>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Roles</dt>
          <dd>{target.roles.map((r) => r.name).join(", ") || "—"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Two-factor</dt>
          <dd>{target.twoFactorEnabled ? "On" : "Not set up"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Active sessions</dt>
          <dd>{target.activeSessions}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Last sign-in</dt>
          <dd>{formatUtc(target.lastSignInAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Added</dt>
          <dd>{formatUtc(target.createdAt)}</dd>
        </div>
        {target.invitation.state !== "none" ? (
          <div>
            <dt className="text-muted-foreground">
              {target.invitation.state === "expired"
                ? "Invitation expired"
                : "Invitation expires"}
            </dt>
            <dd>{formatUtc(target.invitation.expiresAt)}</dd>
          </div>
        ) : target.status === "INVITED" ? (
          <div>
            <dt className="text-muted-foreground">Invitation</dt>
            <dd>Revoked</dd>
          </div>
        ) : null}
        {target.disabledAt ? (
          <div>
            <dt className="text-muted-foreground">Disabled</dt>
            <dd>{formatUtc(target.disabledAt)}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted-foreground">Permissions</dt>
          <dd>{targetAccess.permissions.size}</dd>
        </div>
      </dl>

      {hasPermission(access, "admins.manage") && !canManage ? (
        <p className="bg-muted mb-6 rounded-lg border p-3 text-sm">
          {isSelf
            ? "This is your own account. Another admin can change its roles or status."
            : isOwner
              ? "This is the Owner's account. Nobody can disable it or change its roles; ownership moves only by transfer."
              : "This person has permissions you don't have, so you can't manage their account."}
        </p>
      ) : null}

      <AdminManagePanel
        admin={{
          id: target.id,
          label,
          status: target.status,
          roleIds: target.roles.map((r) => r.id),
          isAdminRole: targetAccess.isAdminRole,
          invitationState: target.invitation.state,
        }}
        roles={roles}
        canManage={canManage}
        canOfferOwnership={canOfferOwnership}
      />

      <h2 className="mt-8 mb-2 font-semibold">Changes to this account</h2>
      <AuditTable rows={about.rows} />
      <h2 className="mt-8 mb-2 font-semibold">Recent actions by {label}</h2>
      <AuditTable rows={by.rows} />
    </div>
  );
}
