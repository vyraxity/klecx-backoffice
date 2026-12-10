import "server-only";
import { db } from "@/server/db/client";
import { errInfo, log } from "@/server/log";
import type { Prisma } from "@/server/db/generated/client";

/**
 * The backoffice audit log (guide Step 1.3, A7 rule 5). Every write made in the
 * backoffice — and every refused attempt at one — leaves a row. Rows are never
 * changed or deleted (a database trigger refuses both).
 *
 * `metadata` holds **ids, keys and numbers only**: no names, emails, free text
 * or anything a person wrote. Values that don't look like that are dropped
 * (and logged by key), so a careless caller can't leak personal details here.
 * The reason is the one free-text field: staff write it for the record.
 */

export type AuditResult = "ok" | "refused" | "error";

export type AuditEntry = {
  /** The staff member; null for the system (scripts, expiry sweeps). */
  adminId: string | null;
  /** `<area>.<verb>`, e.g. `admin.invited`, `role.updated`, `user.suspended`. */
  action: string;
  permission?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  result: AuditResult;
  requestId?: string | null;
  ip?: string | null;
};

/** An id, a key, an enum value or an ISO date: letters, digits and `._:-`, up to 100 characters. */
const SAFE_STRING = /^[A-Za-z0-9._:-]{1,100}$/;

type SafeValue = string | number | boolean | null | SafeValue[];

function safeValue(v: unknown): SafeValue | undefined {
  if (v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return SAFE_STRING.test(v) ? v : undefined;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) {
    const items = v.slice(0, 100).map(safeValue);
    return items.every((i) => i !== undefined)
      ? (items as SafeValue[])
      : undefined;
  }
  return undefined;
}

/** Keeps only id/number/boolean values (one level deep). */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | null | undefined
) {
  if (!metadata) return { clean: null, dropped: [] as string[] };
  const clean: Record<string, SafeValue> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (!SAFE_STRING.test(key)) {
      dropped.push("(key)");
      continue;
    }
    const safe = safeValue(value);
    if (safe === undefined) dropped.push(key);
    else clean[key] = safe;
  }
  return { clean: Object.keys(clean).length ? clean : null, dropped };
}

export const AUDIT_REASON_MAX = 500;

function toRow(entry: AuditEntry): Prisma.AdminAuditLogUncheckedCreateInput {
  const { clean, dropped } = sanitizeAuditMetadata(entry.metadata);
  if (dropped.length)
    log.warn({ action: entry.action, dropped }, "audit_metadata_dropped");
  return {
    adminId: entry.adminId,
    action: entry.action.slice(0, 100),
    permission: entry.permission ?? null,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId?.slice(0, 100) ?? null,
    reason: entry.reason?.trim().slice(0, AUDIT_REASON_MAX) || null,
    metadata: clean ?? undefined,
    result: entry.result,
    requestId: entry.requestId?.slice(0, 100) ?? null,
    ip: entry.ip?.slice(0, 100) ?? null,
  };
}

/**
 * Writes one audit row. Pass `tx` to write it in the same transaction as the
 * change (then a failure rolls the change back). Without `tx` it never throws:
 * a refused attempt must still answer the person even if the row can't be written.
 */
export async function audit(
  entry: AuditEntry,
  tx?: Prisma.TransactionClient
): Promise<void> {
  if (tx) {
    await tx.adminAuditLog.create({ data: toRow(entry) });
    return;
  }
  try {
    await db.adminAuditLog.create({ data: toRow(entry) });
  } catch (err) {
    log.error(
      { err: errInfo(err), action: entry.action },
      "audit_write_failed"
    );
  }
}
