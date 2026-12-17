import { NextResponse } from "next/server";
import { AdminAuthError } from "@/server/auth/session";
import { requirePermissionForApi, Refused } from "@/server/authz/permissions";
import { audit } from "@/server/audit";
import { KlecxError } from "@/server/klecx/client";
import {
  getCreditHistory,
  parseHistoryFilters,
} from "@/server/services/credits";
import { csvCell } from "@/lib/format/csv";
import { HISTORY_LABELS, USAGE_KIND_LABELS } from "@/lib/schemas/klecx/credits";

/** Lines in one download (Klecx's limit for one call). */
const CSV_MAX_ROWS = 5000;

/**
 * Step 5.2: a person's credit history as CSV (`credits.read`), up to 5,000
 * lines, newest first, with the Credits tab's filter. Text cells are
 * formula-safe; amounts stay numbers (negative = spent). Audited.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  let actor;
  try {
    actor = await requirePermissionForApi(request.headers, "credits.read");
  } catch (err) {
    if (err instanceof AdminAuthError)
      return NextResponse.json({ error: err.code }, { status: err.status });
    throw err;
  }
  const userId = decodeURIComponent((await params).userId);
  const { type } = parseHistoryFilters(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  try {
    const { entries } = await getCreditHistory(actor, userId, {
      type,
      limit: CSV_MAX_ROWS,
    });
    const lines = [
      [
        "date",
        "type",
        "description",
        "model",
        "by_collaborator",
        "credits",
        "balance_after",
      ]
        .map(csvCell)
        .join(","),
      ...entries.map((e) =>
        [
          csvCell(e.at),
          csvCell(e.type),
          csvCell(
            e.type === "usage"
              ? (USAGE_KIND_LABELS[e.label] ?? e.label)
              : (HISTORY_LABELS[e.label] ?? e.label)
          ),
          csvCell(e.modelKey ?? ""),
          csvCell(e.byOther ? "yes" : ""),
          String(e.amount),
          String(e.balanceAfter),
        ].join(",")
      ),
    ];
    await audit({
      adminId: actor.id,
      action: "user.credit_history_exported",
      permission: "credits.read",
      targetType: "user",
      targetId: userId,
      metadata: { type, rows: entries.length },
      result: "ok",
      requestId: actor.requestId,
      ip: actor.ip,
    });
    return new NextResponse(`${lines.join("\n")}\n`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="credit-history-${userId}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof Refused) {
      const status = err.code === "not_found" ? 404 : 403;
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status }
      );
    }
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
