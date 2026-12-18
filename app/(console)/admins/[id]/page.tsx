import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getAdminAccess,
  hasPermission,
  requirePermission,
} from "@/server/authz/permissions";
import { listAdmins } from "@/server/services/admins";
import { canGrant, listRoles } from "@/server/services/roles";
import { listAuditLog } from "@/server/services/audit-log";
import {
  DateTime,
  KeyValue,
  PageHeader,
  StatusBadge,
} from "@/components/shared";
import { AdminManagePanel } from "@/components/admin/admin-manage-panel";
import { AuditTable } from "@/components/admin/audit-table";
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
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        breadcrumbs={[{ label: "Admins", href: "/admins" }, { label }]}
        title={label}
        description={target.name ? target.email : undefined}
        badge={
          <StatusBadge
            tone={
              target.status === "ACTIVE"
                ? "success"
                : target.status === "DISABLED"
                  ? "danger"
                  : "warning"
            }
            dot
          >
            {target.status.toLowerCase()}
          </StatusBadge>
        }
      />

      <KeyValue
        className="mb-6"
        columns={4}
        items={[
          {
            label: "Roles",
            value: target.roles.map((r) => r.name).join(", ") || "—",
          },
          {
            label: "Two-factor",
            value: target.twoFactorEnabled ? "On" : "Not set up",
          },
          {
            label: "Active sessions",
            value: target.activeSessions,
          },
          {
            label: "Permissions",
            value: targetAccess.permissions.size,
          },
          {
            label: "Last sign-in",
            value: <DateTime value={target.lastSignInAt} />,
          },
          {
            label: "Added",
            value: <DateTime value={target.createdAt} />,
          },
          {
            label:
              target.invitation.state === "expired"
                ? "Invitation expired"
                : "Invitation expires",
            value: <DateTime value={target.invitation.expiresAt} />,
            hidden: target.invitation.state === "none",
          },
          {
            label: "Invitation",
            value: "Revoked",
            hidden:
              target.invitation.state !== "none" || target.status !== "INVITED",
          },
          {
            label: "Disabled",
            value: <DateTime value={target.disabledAt} />,
            hidden: !target.disabledAt,
          },
        ]}
      />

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
          twoFactorEnabled: target.twoFactorEnabled,
        }}
        roles={roles}
        canManage={canManage}
        canOfferOwnership={canOfferOwnership}
      />

      <h2 className="mt-8 mb-3 text-sm font-semibold">
        Changes to this account
      </h2>
      <AuditTable rows={about.rows} />
      <h2 className="mt-8 mb-3 text-sm font-semibold">
        Recent actions by {label}
      </h2>
      <AuditTable rows={by.rows} />
    </div>
  );
}
