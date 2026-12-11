import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { listAuditLog, parseAuditFilters } from "@/server/services/audit-log";
import { listAdmins } from "@/server/services/admins";
import { PageHeader } from "@/components/shared";
import { AuditTable } from "@/components/admin/audit-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const metadata: Metadata = { title: "Audit log" };

/** Every write made in the backoffice, and every refused attempt (`admins.read`). Filters live in the URL. */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("admins.read");
  const params = await searchParams;
  const filters = parseAuditFilters(params);
  const cursor = typeof params.cursor === "string" ? params.cursor : undefined;
  const [{ rows, nextCursor }, admins] = await Promise.all([
    listAuditLog(filters, cursor),
    listAdmins(),
  ]);
  const query = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => v) as [string, string][]
  );
  const nextQuery = new URLSearchParams(query);
  if (nextCursor) nextQuery.set("cursor", nextCursor);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Audit log"
        description="Every change made in the backoffice, and every refused attempt. Rows are never edited or deleted. Hover any timestamp for UTC."
        actions={
          <a
            href={`/api/audit/export?${query.toString()}`}
            className="bg-card hover:bg-muted inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
          >
            Export CSV
          </a>
        }
      />
      <form
        method="get"
        className="bg-card mb-6 grid grid-cols-1 items-end gap-3 rounded-lg border p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-6"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-admin">Admin</Label>
          <select
            id="f-admin"
            name="adminId"
            defaultValue={filters.adminId ?? ""}
            className="bg-card h-10 rounded-md border px-2 text-sm"
          >
            <option value="">Anyone</option>
            {admins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name || a.email}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-action">Action</Label>
          <Input
            id="f-action"
            name="action"
            placeholder="admin. or role.updated"
            defaultValue={filters.action ?? ""}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-type">Target type</Label>
          <Input
            id="f-type"
            name="targetType"
            placeholder="admin, role, user…"
            defaultValue={filters.targetType ?? ""}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-target">Target id</Label>
          <Input
            id="f-target"
            name="targetId"
            defaultValue={filters.targetId ?? ""}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-from">From (UTC)</Label>
          <Input
            id="f-from"
            name="from"
            type="date"
            defaultValue={filters.from ?? ""}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-to">To (UTC)</Label>
          <Input
            id="f-to"
            name="to"
            type="date"
            defaultValue={filters.to ?? ""}
          />
        </div>
        <div className="col-span-full flex gap-2">
          <Button type="submit" size="sm">
            Filter
          </Button>
          <Link
            href="/audit"
            className="inline-flex h-8 items-center px-2 text-sm underline underline-offset-4"
          >
            Clear
          </Link>
        </div>
      </form>
      <AuditTable rows={rows} />
      <div className="mt-4 flex gap-4 text-sm">
        {cursor ? (
          <Link
            href={`/audit?${query.toString()}`}
            className="underline underline-offset-4"
          >
            Newest
          </Link>
        ) : null}
        {nextCursor ? (
          <Link
            href={`/audit?${nextQuery.toString()}`}
            className="underline underline-offset-4"
          >
            Older
          </Link>
        ) : null}
      </div>
    </div>
  );
}
