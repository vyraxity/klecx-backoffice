import "server-only";
import { randomUUID } from "node:crypto";
import { headers as nextHeaders } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { clientIp } from "@/server/rate-limit";
import {
  AdminAuthError,
  getAdminSession,
  requireAdmin,
  type SignedInAdmin,
} from "@/server/auth/session";
import {
  ADMIN_ROLE_KEY,
  OWNER_ROLE_KEY,
  rolePermissions,
  type Permission,
} from "@/lib/permissions/catalog";
import { STEP_UP_WINDOW_SECONDS } from "@/lib/auth/policy";

/**
 * Who may do what (guide A3, Step 1.3). An admin's permissions are the union
 * of their roles' permissions, read from the database on every request (no
 * cache: a removed role or a disabled account takes effect at once).
 *
 * - Pages: `requirePermission("admins.read")` (redirects to `/forbidden`).
 * - Server actions: `actorFor()` + a service that calls `authorize()`.
 * - API routes: `requirePermissionForApi(headers, perm)` (throws 401/403).
 *
 * Services take an `Actor` and check permissions and step-up themselves, so
 * the rule holds whichever action or route calls them.
 */

export type AdminAccess = {
  adminId: string;
  permissions: ReadonlySet<Permission>;
  roleKeys: string[];
  isOwner: boolean;
  /** Holds the built-in Admin role. */
  isAdminRole: boolean;
  /** Highest per-adjustment limit of their roles (credits); null = may not adjust without approval. */
  creditAdjustLimit: number | null;
  /** Highest daily limit of their roles; null = none. */
  creditAdjustDailyLimit: number | null;
};

/** The staff member behind a write, with what's needed to check and audit it. */
export type Actor = {
  id: string;
  sessionId: string;
  access: AdminAccess;
  requestId: string;
  ip: string | null;
};

export async function getAdminAccess(adminId: string): Promise<AdminAccess> {
  const rows = await db.adminRole.findMany({
    where: { adminId },
    select: {
      role: {
        select: {
          key: true,
          builtIn: true,
          permissions: true,
          creditAdjustLimit: true,
          creditAdjustDailyLimit: true,
        },
      },
    },
  });
  const permissions = new Set<Permission>();
  let creditAdjustLimit: number | null = null;
  let creditAdjustDailyLimit: number | null = null;
  let anyRoleWithoutDailyLimit = false;
  for (const { role } of rows) {
    rolePermissions(role).forEach((p) => permissions.add(p));
    if (role.creditAdjustLimit !== null) {
      creditAdjustLimit = Math.max(
        creditAdjustLimit ?? 0,
        role.creditAdjustLimit
      );
      if (role.creditAdjustDailyLimit === null) anyRoleWithoutDailyLimit = true;
      else
        creditAdjustDailyLimit = Math.max(
          creditAdjustDailyLimit ?? 0,
          role.creditAdjustDailyLimit
        );
    }
  }
  const roleKeys = rows.map((r) => r.role.key).sort();
  return {
    adminId,
    permissions,
    roleKeys,
    isOwner: roleKeys.includes(OWNER_ROLE_KEY),
    isAdminRole: roleKeys.includes(ADMIN_ROLE_KEY),
    creditAdjustLimit,
    // "Their credit limit is the highest of their roles' limits": a role with
    // no daily limit lifts it.
    creditAdjustDailyLimit: anyRoleWithoutDailyLimit
      ? null
      : creditAdjustDailyLimit,
  };
}

export function hasPermission(
  access: Pick<AdminAccess, "permissions">,
  perm: Permission
): boolean {
  return access.permissions.has(perm);
}

// ── Refusals ────────────────────────────────────────────────────────────────

export type RefusalCode =
  | "forbidden"
  | "step_up_required"
  | "owner_protected"
  | "not_on_self"
  | "cannot_grant"
  | "not_found"
  | "invalid"
  | "conflict";

const STATUS: Record<RefusalCode, number> = {
  forbidden: 403,
  step_up_required: 403,
  owner_protected: 403,
  not_on_self: 403,
  cannot_grant: 403,
  not_found: 404,
  invalid: 400,
  conflict: 409,
};

/** A refused action. `message` is safe to show to staff. */
export class Refused extends Error {
  readonly status: number;
  constructor(
    readonly code: RefusalCode,
    message?: string
  ) {
    super(message ?? code);
    this.name = "Refused";
    this.status = STATUS[code];
  }
}

/**
 * The permission check every service runs first. A missing permission is
 * audited as `refused`. With `stepUp`, the session must have had a fresh
 * two-factor code within the last 5 minutes.
 */
export async function authorize(
  actor: Actor,
  perm: Permission,
  opts: {
    action: string;
    stepUp?: boolean;
    targetType?: string;
    targetId?: string | null;
  }
): Promise<void> {
  if (!hasPermission(actor.access, perm)) {
    await auditRefusal(actor, opts.action, perm, "forbidden", opts);
    throw new Refused("forbidden", "You don't have permission to do this.");
  }
  if (opts.stepUp && !(await hasFreshStepUp(actor.sessionId))) {
    throw new Refused(
      "step_up_required",
      "Enter a code from your authenticator app to continue."
    );
  }
}

export async function auditRefusal(
  actor: Actor,
  action: string,
  permission: Permission | null,
  code: RefusalCode,
  target: { targetType?: string; targetId?: string | null } = {}
) {
  await audit({
    adminId: actor.id,
    action,
    permission,
    targetType: target.targetType ?? null,
    targetId: target.targetId ?? null,
    metadata: { refusal: code },
    result: "refused",
    requestId: actor.requestId,
    ip: actor.ip,
  });
}

// ── Step-up ─────────────────────────────────────────────────────────────────

export async function hasFreshStepUp(
  sessionId: string,
  now = new Date()
): Promise<boolean> {
  const s = await db.session.findUnique({
    where: { id: sessionId },
    select: { stepUpAt: true },
  });
  return Boolean(
    s?.stepUpAt &&
    now.getTime() - s.stepUpAt.getTime() <= STEP_UP_WINDOW_SECONDS * 1000
  );
}

// ── Building an actor from a request ────────────────────────────────────────

export function requestIdFrom(h: Headers): string {
  const given = h.get("x-request-id") ?? h.get("x-vercel-id");
  return given && /^[\w.:-]{1,100}$/.test(given) ? given : randomUUID();
}

export async function actorFromSession(
  admin: SignedInAdmin,
  h: Headers
): Promise<Actor> {
  return {
    id: admin.id,
    sessionId: admin.sessionId,
    access: await getAdminAccess(admin.id),
    requestId: requestIdFrom(h),
    ip: clientIp(h),
  };
}

/** For server actions: the signed-in staff member as an `Actor` (redirects to sign-in otherwise). */
export async function actorFor(): Promise<Actor> {
  const admin = await requireAdmin();
  return actorFromSession(admin, await nextHeaders());
}

/**
 * For pages: signed in with two-factor and holding `perm` (any of `perm` when
 * an array; `null` = any signed-in staff member, for pages that show only
 * one's own things). Otherwise redirects to `/forbidden`.
 */
export async function requirePermission(
  perm: Permission | readonly Permission[] | null
): Promise<{ admin: SignedInAdmin; access: AdminAccess }> {
  const admin = await requireAdmin();
  const access = await getAdminAccess(admin.id);
  if (perm === null) return { admin, access };
  const wanted = typeof perm === "string" ? [perm] : perm;
  if (!wanted.some((p) => access.permissions.has(p))) redirect("/forbidden");
  return { admin, access };
}

/** For API route handlers: like `requirePermission()`, but throws (401 signed out, 403 without it). */
export async function requirePermissionForApi(
  h: Headers,
  perm: Permission
): Promise<Actor> {
  const s = await getAdminSession(h);
  if (s.state === "signed_out") throw new AdminAuthError(401, "signed_out");
  if (s.state === "needs_two_factor")
    throw new AdminAuthError(403, "two_factor_required");
  const actor = await actorFromSession(s.admin, h);
  if (!actor.access.permissions.has(perm)) {
    await auditRefusal(actor, "api.refused", perm, "forbidden");
    throw new AdminAuthError(403, "forbidden");
  }
  return actor;
}
