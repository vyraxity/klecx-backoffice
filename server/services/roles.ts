import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import {
  authorize,
  auditRefusal,
  Refused,
  type Actor,
  type AdminAccess,
} from "@/server/authz/permissions";
import { log } from "@/server/log";
import {
  BUILT_IN_ROLES,
  CREDIT_ADJUST_HARD_LIMIT,
  GRANTABLE_PERMISSIONS,
  OWNER_ROLE_KEY,
  includesAll,
  isPermission,
  rolePermissions,
  type Permission,
} from "@/lib/permissions/catalog";

/**
 * Roles (guide A3, Step 1.3). Built-in roles come from the catalog and can't be
 * edited; the Owner, Admins (and anyone else with `admins.manage`) create and
 * edit custom roles from the same permissions, never with a permission or a
 * credit limit they don't hold themselves. Roles are never deleted.
 */

/** Creates or updates the built-in roles' rows (ids = keys). Idempotent; run at server start and by tests. */
export async function syncBuiltInRoles(): Promise<void> {
  for (const r of BUILT_IN_ROLES) {
    const data = {
      key: r.key,
      name: r.name,
      description: r.description,
      builtIn: true,
      permissions: [...r.permissions],
      creditAdjustLimit: r.creditAdjustLimit,
      creditAdjustDailyLimit: r.creditAdjustDailyLimit,
    };
    await db.role.upsert({
      where: { id: r.key },
      create: { id: r.key, ...data },
      update: data,
    });
  }
}

export type RoleSummary = {
  id: string;
  key: string;
  name: string;
  description: string;
  builtIn: boolean;
  permissions: Permission[];
  creditAdjustLimit: number | null;
  creditAdjustDailyLimit: number | null;
  holders: number;
};

export async function listRoles(): Promise<RoleSummary[]> {
  const rows = await db.role.findMany({
    orderBy: [{ builtIn: "desc" }, { createdAt: "asc" }],
    include: { _count: { select: { holders: true } } },
  });
  const builtInOrder = new Map<string, number>(
    BUILT_IN_ROLES.map((r, i) => [r.key, i])
  );
  return rows
    .map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      builtIn: r.builtIn,
      permissions: rolePermissions(r),
      creditAdjustLimit: r.creditAdjustLimit,
      creditAdjustDailyLimit: r.creditAdjustDailyLimit,
      holders: r._count.holders,
    }))
    .sort(
      (a, b) =>
        (builtInOrder.get(a.key) ?? 99) - (builtInOrder.get(b.key) ?? 99)
    );
}

export async function getRole(id: string): Promise<RoleSummary | null> {
  return (await listRoles()).find((r) => r.id === id) ?? null;
}

/**
 * Whether `access` may give (or take away) a role with these permissions and
 * limits: every permission must be its own, and the credit limits no higher
 * than its own (guide A3: "nobody grants a permission they don't have").
 */
export function canGrant(
  access: Pick<
    AdminAccess,
    "permissions" | "creditAdjustLimit" | "creditAdjustDailyLimit"
  >,
  role: {
    permissions: readonly string[];
    creditAdjustLimit: number | null;
    creditAdjustDailyLimit: number | null;
  }
): boolean {
  if (!includesAll(access.permissions, role.permissions)) return false;
  if (
    role.creditAdjustLimit !== null &&
    role.creditAdjustLimit > (access.creditAdjustLimit ?? 0)
  )
    return false;
  if (
    role.creditAdjustLimit !== null &&
    access.creditAdjustDailyLimit !== null &&
    (role.creditAdjustDailyLimit === null ||
      role.creditAdjustDailyLimit > access.creditAdjustDailyLimit)
  ) {
    return false;
  }
  return true;
}

export type RoleInput = {
  name: string;
  description?: string;
  permissions: string[];
  creditAdjustLimit: number | null;
  creditAdjustDailyLimit: number | null;
  reason: string;
};

function cleanRoleInput(input: RoleInput) {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (name.length < 2) throw new Refused("invalid", "Give the role a name.");
  const description = (input.description ?? "").trim().slice(0, 300);
  const permissions = [...new Set(input.permissions)];
  for (const p of permissions) {
    if (!isPermission(p)) throw new Refused("invalid", "Unknown permission.");
    if (!GRANTABLE_PERMISSIONS.includes(p)) {
      throw new Refused(
        "invalid",
        "Transferring ownership belongs to the Owner role only."
      );
    }
  }
  if (permissions.length === 0)
    throw new Refused("invalid", "Choose at least one permission.");
  const canAdjust = permissions.includes("credits.adjust");
  const checkLimit = (v: number | null, label: string) => {
    if (v === null) return null;
    if (!Number.isInteger(v) || v < 0 || v > CREDIT_ADJUST_HARD_LIMIT) {
      throw new Refused(
        "invalid",
        `${label} must be a whole number from 0 to ${CREDIT_ADJUST_HARD_LIMIT}.`
      );
    }
    return v;
  };
  // Limits only mean something with credits.adjust; without it they're cleared.
  const creditAdjustLimit = canAdjust
    ? checkLimit(input.creditAdjustLimit, "The per-adjustment limit")
    : null;
  if (canAdjust && creditAdjustLimit === null) {
    throw new Refused(
      "invalid",
      "A role that adjusts credits needs a per-adjustment limit."
    );
  }
  const daily = canAdjust ? input.creditAdjustDailyLimit : null;
  if (daily !== null && !(Number.isInteger(daily) && daily >= 0)) {
    throw new Refused("invalid", "The daily limit must be a whole number.");
  }
  if (
    daily !== null &&
    creditAdjustLimit !== null &&
    daily < creditAdjustLimit
  ) {
    throw new Refused(
      "invalid",
      "The daily limit can't be lower than the per-adjustment limit."
    );
  }
  const reason = input.reason.trim();
  if (!reason) throw new Refused("invalid", "Give a reason.");
  return {
    name,
    description,
    permissions: permissions as Permission[],
    creditAdjustLimit,
    creditAdjustDailyLimit: daily,
    reason,
  };
}

async function assertNameFree(name: string, exceptId?: string) {
  const clash = await db.role.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw new Refused("conflict", "Another role has this name.");
}

function roleKeyFor(name: string) {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return `custom_${slug || "role"}_${randomBytes(3).toString("hex")}`;
}

export async function createCustomRole(
  actor: Actor,
  input: RoleInput
): Promise<{ id: string }> {
  await authorize(actor, "admins.manage", {
    action: "role.created",
    stepUp: true,
    targetType: "role",
  });
  const role = cleanRoleInput(input);
  if (!canGrant(actor.access, role)) {
    await auditRefusal(actor, "role.created", "admins.manage", "cannot_grant", {
      targetType: "role",
    });
    throw new Refused(
      "cannot_grant",
      "A role can only hold permissions and credit limits you have yourself."
    );
  }
  await assertNameFree(role.name);

  const created = await db.$transaction(async (tx) => {
    const row = await tx.role.create({
      data: {
        key: roleKeyFor(role.name),
        name: role.name,
        description: role.description,
        builtIn: false,
        permissions: role.permissions,
        creditAdjustLimit: role.creditAdjustLimit,
        creditAdjustDailyLimit: role.creditAdjustDailyLimit,
        createdById: actor.id,
      },
      select: { id: true, key: true },
    });
    await audit(
      {
        adminId: actor.id,
        action: "role.created",
        permission: "admins.manage",
        targetType: "role",
        targetId: row.id,
        reason: role.reason,
        metadata: {
          key: row.key,
          permissions: role.permissions,
          creditAdjustLimit: role.creditAdjustLimit,
          creditAdjustDailyLimit: role.creditAdjustDailyLimit,
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
    return row;
  });
  log.info({ adminId: actor.id, roleId: created.id }, "role_created");
  return { id: created.id };
}

export async function updateCustomRole(
  actor: Actor,
  roleId: string,
  input: RoleInput
): Promise<void> {
  await authorize(actor, "admins.manage", {
    action: "role.updated",
    stepUp: true,
    targetType: "role",
    targetId: roleId,
  });
  const existing = await db.role.findUnique({ where: { id: roleId } });
  if (!existing) throw new Refused("not_found", "This role doesn't exist.");
  if (existing.builtIn) {
    await auditRefusal(actor, "role.updated", "admins.manage", "invalid", {
      targetType: "role",
      targetId: roleId,
    });
    throw new Refused("invalid", "Built-in roles can't be edited.");
  }
  const role = cleanRoleInput(input);
  // Both what the role held and what it will hold must be within the editor's own powers.
  if (
    !canGrant(actor.access, role) ||
    !canGrant(actor.access, {
      ...existing,
      permissions: rolePermissions(existing),
    })
  ) {
    await auditRefusal(actor, "role.updated", "admins.manage", "cannot_grant", {
      targetType: "role",
      targetId: roleId,
    });
    throw new Refused(
      "cannot_grant",
      "A role can only hold permissions and credit limits you have yourself."
    );
  }
  await assertNameFree(role.name, roleId);

  const before = rolePermissions(existing);
  await db.$transaction(async (tx) => {
    await tx.role.update({
      where: { id: roleId },
      data: {
        name: role.name,
        description: role.description,
        permissions: role.permissions,
        creditAdjustLimit: role.creditAdjustLimit,
        creditAdjustDailyLimit: role.creditAdjustDailyLimit,
      },
    });
    await audit(
      {
        adminId: actor.id,
        action: "role.updated",
        permission: "admins.manage",
        targetType: "role",
        targetId: roleId,
        reason: role.reason,
        metadata: {
          added: role.permissions.filter((p) => !before.includes(p)),
          removed: before.filter((p) => !role.permissions.includes(p)),
          creditAdjustLimit: role.creditAdjustLimit,
          creditAdjustDailyLimit: role.creditAdjustDailyLimit,
        },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}

/** Roles that may be given through invitations and role changes: every role except Owner. */
export async function assignableRoles(ids: string[]) {
  const unique = [...new Set(ids)];
  const rows = await db.role.findMany({ where: { id: { in: unique } } });
  if (rows.length !== unique.length)
    throw new Refused("invalid", "Unknown role.");
  if (rows.some((r) => r.key === OWNER_ROLE_KEY)) {
    throw new Refused(
      "invalid",
      "The Owner role can't be given; it moves only by ownership transfer."
    );
  }
  return rows.map((r) => ({ ...r, permissions: rolePermissions(r) }));
}
