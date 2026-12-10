import { NextResponse } from "next/server";
import { AdminAuthError } from "@/server/auth/session";
import { requirePermissionForApi } from "@/server/authz/permissions";
import { audit } from "@/server/audit";
import { auditLogCsv, parseAuditFilters } from "@/server/services/audit-log";

/** CSV of the audit log with the page's filters (`admins.read`, at most 10,000 rows). The export itself is audited. */
export async function GET(request: Request) {
  let actor;
  try {
    actor = await requirePermissionForApi(request.headers, "admins.read");
  } catch (err) {
    if (err instanceof AdminAuthError)
      return NextResponse.json({ error: err.code }, { status: err.status });
    throw err;
  }
  const filters = parseAuditFilters(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  const { csv, rows, truncated } = await auditLogCsv(filters);
  await audit({
    adminId: actor.id,
    action: "audit_log.exported",
    permission: "admins.read",
    metadata: { rows, truncated, ...filters },
    result: "ok",
    requestId: actor.requestId,
    ip: actor.ip,
  });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="backoffice-audit-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
