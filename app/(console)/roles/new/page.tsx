import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { PageTitle } from "@/components/admin/page-header";
import { RoleForm } from "@/components/admin/role-form";

export const metadata: Metadata = { title: "New role" };

export default async function NewRolePage() {
  const { access } = await requirePermission("admins.manage");
  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <PageTitle
        title="New custom role"
        description="You can only give a role permissions and credit limits you have yourself. Roles can't be deleted; remove their holders instead."
      />
      <RoleForm held={[...access.permissions]} />
    </div>
  );
}
