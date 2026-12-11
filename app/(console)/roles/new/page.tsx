import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { PageHeader } from "@/components/shared";
import { RoleForm } from "@/components/admin/role-form";

export const metadata: Metadata = { title: "New role" };

export default async function NewRolePage() {
  const { access } = await requirePermission("admins.manage");
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        breadcrumbs={[
          { label: "Roles", href: "/roles" },
          { label: "New custom role" },
        ]}
        title="New custom role"
        description="You can only give a role permissions and credit limits you have yourself. Roles can't be deleted; remove their holders instead."
      />
      <RoleForm held={[...access.permissions]} />
    </div>
  );
}
