import { NextResponse } from "next/server";
import { AdminAuthError } from "@/server/auth/session";
import { requirePermissionForApi } from "@/server/authz/permissions";
import { audit } from "@/server/audit";
import { KlecxError } from "@/server/klecx/client";
import { exportCostBreakdownCsv } from "@/server/services/costs";
import { parseCostRangeParams } from "@/lib/costs/ranges";
import { isExplorerSortKey } from "@/lib/costs/explorer";
import { klecxCostBreakdownBySchema } from "@/lib/schemas/klecx/costs";

/**
 * CSV export for Costs → Explorer (`costs.read`, guide Step 3.3).
 * Formula-safe, permission-checked, and audited in `admin_audit_log`.
 */
export async function GET(request: Request) {
  let actor;
  try {
    actor = await requirePermissionForApi(request.headers, "costs.read");
  } catch (err) {
    if (err instanceof AdminAuthError)
      return NextResponse.json({ error: err.code }, { status: err.status });
    throw err;
  }

  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const range = parseCostRangeParams(sp);
  const parsedBy = klecxCostBreakdownBySchema.safeParse(sp.by ?? "kind");
  const by = parsedBy.success ? parsedBy.data : "kind";
  const sortKey = isExplorerSortKey(sp.sort) ? sp.sort : "providerCost";
  const dir = sp.dir === "asc" ? "asc" : "desc";

  try {
    const { csv, rows, filename } = await exportCostBreakdownCsv(
      actor,
      range,
      by,
      { key: sortKey, dir }
    );
    await audit({
      adminId: actor.id,
      action: "costs.exported",
      permission: "costs.read",
      metadata: { by, from: range.from, to: range.to, rows },
      result: "ok",
      requestId: actor.requestId,
      ip: actor.ip,
    });
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof KlecxError) {
      const status = err.status && err.status >= 400 ? err.status : 502;
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message: err.message,
            requestId: err.requestId,
          },
        },
        { status }
      );
    }
    throw err;
  }
}
