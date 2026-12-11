import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requirePermission } from "@/server/authz/permissions";
import { db } from "@/server/db/client";
import { navFor } from "@/lib/permissions/nav";
import { Credits, KeyValue, PageHeader, StatusBadge } from "@/components/shared";

export const metadata: Metadata = { title: "Overview" };

/**
 * Overview placeholder (guide Step 1.4). Live cost, revenue, and operational
 * overview dashboards arrive in Step 3.3.
 */
export default async function HomePage() {
  const { admin, access } = await requirePermission(null);
  const roleRows = await db.adminRole.findMany({
    where: { adminId: admin.id },
    select: { role: { select: { name: true } } },
    orderBy: { grantedAt: "asc" },
  });
  const roleNames = roleRows.map((r) => r.role.name);
  const availableItems = navFor(access.permissions)
    .flatMap((g) => g.items)
    .filter((item) => item.href !== "/");

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Overview"
        description={`Signed in as ${admin.name || admin.email}. Cost, revenue, and operational summaries arrive in Step 3.3.`}
      />

      <KeyValue
        title="Your access"
        columns={3}
        items={[
          {
            label: "Roles",
            value:
              roleNames.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {roleNames.map((name) => (
                    <StatusBadge key={name} tone="info">
                      {name}
                    </StatusBadge>
                  ))}
                </div>
              ) : (
                "—"
              ),
          },
          {
            label: "Permissions",
            value: `${access.permissions.size} granted`,
          },
          {
            label: "Credit adjustment limit",
            value:
              access.creditAdjustLimit === null ? (
                "None"
              ) : (
                <Credits amount={access.creditAdjustLimit} />
              ),
          },
        ]}
      />

      {availableItems.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Available sections</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {availableItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="bg-card hover:bg-muted/50 group flex items-center justify-between rounded-lg border p-4 transition-colors"
              >
                <div>
                  <p className="text-muted-foreground text-xs">{item.group}</p>
                  <p className="mt-0.5 text-sm font-medium">{item.label}</p>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="text-muted-foreground h-4 w-4 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
