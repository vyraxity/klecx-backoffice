import "server-only";
import { db } from "@/server/db/client";
import type { Prisma } from "@/server/db/generated/client";

/**
 * Reading the backoffice audit log (Audit log screen and its CSV export,
 * `admins.read`). Rows come newest first; ids are UUID v7, so they sort by
 * time and work as a cursor.
 */

export type AuditFilters = {
  adminId?: string;
  /** Exact action, or a prefix ending in "." (e.g. "admin."). */
  action?: string;
  targetType?: string;
  targetId?: string;
  /** UTC day, YYYY-MM-DD, inclusive. */
  from?: string;
  to?: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN = /^[A-Za-z0-9._:-]{1,100}$/;

/** Keeps only well-formed filters (they come from the URL). */
export function parseAuditFilters(
  params: Record<string, string | string[] | undefined>
): AuditFilters {
  const one = (k: string) => {
    const v = params[k];
    const s = (Array.isArray(v) ? v[0] : v)?.trim();
    return s ? s : undefined;
  };
  const f: AuditFilters = {};
  for (const k of ["adminId", "action", "targetType", "targetId"] as const) {
    const v = one(k);
    if (v && TOKEN.test(v)) f[k] = v;
  }
  for (const k of ["from", "to"] as const) {
    const v = one(k);
    if (v && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)))
      f[k] = v;
  }
  return f;
}

function where(f: AuditFilters): Prisma.AdminAuditLogWhereInput {
  const w: Prisma.AdminAuditLogWhereInput = {};
  if (f.adminId) w.adminId = f.adminId;
  if (f.action)
    w.action = f.action.endsWith(".") ? { startsWith: f.action } : f.action;
  if (f.targetType) w.targetType = f.targetType;
  if (f.targetId) w.targetId = f.targetId;
  if (f.from || f.to) {
    w.createdAt = {
      ...(f.from ? { gte: new Date(`${f.from}T00:00:00.000Z`) } : {}),
      ...(f.to
        ? {
            lt: new Date(
              new Date(`${f.to}T00:00:00.000Z`).getTime() + 86_400_000
            ),
          }
        : {}),
    };
  }
  return w;
}

const SELECT = {
  id: true,
  createdAt: true,
  adminId: true,
  admin: { select: { name: true, email: true } },
  action: true,
  permission: true,
  targetType: true,
  targetId: true,
  reason: true,
  metadata: true,
  result: true,
  requestId: true,
  ip: true,
} satisfies Prisma.AdminAuditLogSelect;

export type AuditRow = Prisma.AdminAuditLogGetPayload<{
  select: typeof SELECT;
}>;

export const AUDIT_PAGE_SIZE = 50;

export async function listAuditLog(
  f: AuditFilters,
  cursor?: string
): Promise<{ rows: AuditRow[]; nextCursor: string | null }> {
  const rows = await db.adminAuditLog.findMany({
    where: {
      ...where(f),
      ...(cursor && TOKEN.test(cursor) ? { id: { lt: cursor } } : {}),
    },
    orderBy: { id: "desc" },
    take: AUDIT_PAGE_SIZE + 1,
    select: SELECT,
  });
  const more = rows.length > AUDIT_PAGE_SIZE;
  const page = more ? rows.slice(0, AUDIT_PAGE_SIZE) : rows;
  return { rows: page, nextCursor: more ? page[page.length - 1]!.id : null };
}

export const AUDIT_CSV_MAX_ROWS = 10_000;

/** A CSV cell: quoted, and never read as a formula by a spreadsheet. */
export function csvCell(v: unknown): string {
  let s =
    v === null || v === undefined
      ? ""
      : v instanceof Date
        ? v.toISOString()
        : typeof v === "object"
          ? JSON.stringify(v)
          : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function auditLogCsv(
  f: AuditFilters
): Promise<{ csv: string; rows: number; truncated: boolean }> {
  const rows = await db.adminAuditLog.findMany({
    where: where(f),
    orderBy: { id: "desc" },
    take: AUDIT_CSV_MAX_ROWS + 1,
    select: SELECT,
  });
  const truncated = rows.length > AUDIT_CSV_MAX_ROWS;
  const header = [
    "id",
    "created_at",
    "admin_id",
    "admin",
    "action",
    "permission",
    "target_type",
    "target_id",
    "reason",
    "metadata",
    "result",
    "request_id",
    "ip",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const r of rows.slice(0, AUDIT_CSV_MAX_ROWS)) {
    lines.push(
      [
        r.id,
        r.createdAt,
        r.adminId,
        r.admin?.name || r.admin?.email || "",
        r.action,
        r.permission,
        r.targetType,
        r.targetId,
        r.reason,
        r.metadata,
        r.result,
        r.requestId,
        r.ip,
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return {
    csv: lines.join("\r\n") + "\r\n",
    rows: Math.min(rows.length, AUDIT_CSV_MAX_ROWS),
    truncated,
  };
}
