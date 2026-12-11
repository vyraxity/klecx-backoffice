import "server-only";
import { db } from "@/server/db/client";
import { endAllSessions } from "@/server/auth/session";
import { audit } from "@/server/audit";
import { hasFreshStepUp, type Actor } from "@/server/authz/permissions";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/auth/policy";

export type OwnSessionItem = {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  userAgent: string | null;
  isCurrent: boolean;
};

export type OwnAccountSummary = {
  id: string;
  email: string;
  name: string;
  status: "INVITED" | "ACTIVE" | "DISABLED";
  twoFactorEnabled: boolean;
  stepUpActive: boolean;
  lastSignInAt: Date | null;
  createdAt: Date;
  roles: { id: string; key: string; name: string }[];
  sessions: OwnSessionItem[];
};

/** Reads the signed-in admin's own profile, two-factor state, and active sessions. */
export async function getOwnAccount(
  adminId: string,
  currentSessionId: string
): Promise<OwnAccountSummary | null> {
  const now = new Date();
  const [admin, stepUpActive] = await Promise.all([
    db.admin.findUnique({
      where: { id: adminId },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        twoFactorEnabled: true,
        lastSignInAt: true,
        createdAt: true,
        roles: {
          select: { role: { select: { id: true, key: true, name: true } } },
          orderBy: { grantedAt: "asc" },
        },
        sessions: {
          // Still usable: not idle-expired, and within the 8 h limit from
          // sign-in (getAdminSession() refuses older ones whatever expiresAt says).
          where: {
            expiresAt: { gt: now },
            createdAt: {
              gt: new Date(now.getTime() - SESSION_MAX_AGE_SECONDS * 1000),
            },
          },
          select: {
            id: true,
            createdAt: true,
            expiresAt: true,
            userAgent: true,
          },
          orderBy: { createdAt: "desc" },
        },
      },
    }),
    hasFreshStepUp(currentSessionId, now),
  ]);
  if (!admin) return null;

  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    status: admin.status,
    twoFactorEnabled: admin.twoFactorEnabled,
    stepUpActive,
    lastSignInAt: admin.lastSignInAt,
    createdAt: admin.createdAt,
    roles: admin.roles.map((r) => r.role),
    sessions: admin.sessions.map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      userAgent: s.userAgent,
      isCurrent: s.id === currentSessionId,
    })),
  };
}

/**
 * Ends every session of the signed-in admin ("Sign out everywhere", guide A3)
 * and records the action in `admin_audit_log`.
 */
export async function endOwnSessions(
  actor: Actor,
  reason?: string
): Promise<{ sessionsEnded: number }> {
  const sessionsEnded = await endAllSessions(actor.id);
  const trimmed = reason?.trim() || "Signed out on all devices";
  await audit({
    adminId: actor.id,
    action: "admin.signed_out_everywhere",
    permission: null,
    targetType: "admin",
    targetId: actor.id,
    reason: trimmed.slice(0, 500),
    metadata: { sessionsEnded },
    result: "ok",
    requestId: actor.requestId,
    ip: actor.ip,
  });
  return { sessionsEnded };
}
