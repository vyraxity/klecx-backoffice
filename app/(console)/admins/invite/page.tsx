import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { canGrant, listRoles } from "@/server/services/roles";
import { PageHeader } from "@/components/shared";
import { InviteForm } from "@/components/admin/invite-form";
import { OWNER_ROLE_KEY } from "@/lib/permissions/catalog";

export const metadata: Metadata = { title: "Invite an admin" };

export default async function InviteAdminPage() {
  const { access } = await requirePermission("admins.manage");
  const roles = (await listRoles())
    .filter((r) => r.key !== OWNER_ROLE_KEY)
    .map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      grantable: canGrant(access, r),
    }));
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        breadcrumbs={[
          { label: "Admins", href: "/admins" },
          { label: "Invite" },
        ]}
        title="Invite an admin"
        description="They get an email with a link (valid 48 hours, works once) to set a name and password, then two-factor sign-in. Their roles apply once they accept."
      />
      <InviteForm roles={roles} />
    </div>
  );
}
