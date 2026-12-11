import "server-only";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import {
  authorize,
  hasPermission,
  Refused,
  type Actor,
} from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import {
  activeIpReveal,
  expireApprovals,
  requestApproval,
} from "@/server/services/approvals";
import {
  klecxSignInIpsSchema,
  klecxUserAuditPageSchema,
  klecxUserDetailSchema,
  klecxUserSearchSchema,
  type KlecxAuditEntry,
  type KlecxSignInIps,
  type KlecxUserDetail,
} from "@/lib/schemas/klecx/users";
import {
  klecxUserCostsSchema,
  type KlecxUserCosts,
} from "@/lib/schemas/klecx/user-costs";

/**
 * People (guide Step 4.1): find a Klecx person and read their account page.
 * Every read goes to Klecx's admin API at the moment it's asked (nothing is
 * copied here). Klecx masks personal details for a token without
 * `users.pii`; this service records who looked at whom (`user.viewed`, no
 * data) when the viewer could see them.
 */

/** Klecx user ids are opaque strings. */
export const KLECX_USER_ID = /^[A-Za-z0-9_-]{1,100}$/;

function checkUserId(userId: string) {
  if (!KLECX_USER_ID.test(userId))
    throw new Refused("not_found", "Unknown person.");
}

const userPath = (userId: string) =>
  `/api/v1/admin/users/${encodeURIComponent(userId)}`;

export async function searchPeople(actor: Actor, q: string) {
  await authorize(actor, "users.read", { action: "user.searched" });
  const query = q.trim().slice(0, 320);
  if (!query) return { items: [], truncated: false };
  const klecx = await klecxFor(actor);
  return klecx.get(
    `/api/v1/admin/users/search?q=${encodeURIComponent(query)}`,
    klecxUserSearchSchema
  );
}

/**
 * The account page. With `users.pii`, the view is written to the audit log
 * (`user.viewed`, target = the person, no data). Pages call it through a
 * per-request cache, so one page view writes one row.
 */
export async function getPerson(
  actor: Actor,
  userId: string
): Promise<KlecxUserDetail> {
  await authorize(actor, "users.read", {
    action: "user.viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const klecx = await klecxFor(actor);
  const person = await klecx.get(userPath(userId), klecxUserDetailSchema);
  if (hasPermission(actor.access, "users.pii")) {
    await audit({
      adminId: actor.id,
      action: "user.viewed",
      permission: "users.pii",
      targetType: "user",
      targetId: userId,
      result: "ok",
      requestId: actor.requestId,
      ip: actor.ip,
    });
  }
  return person;
}

// ── History: Klecx's audit_logs + the backoffice's own audit, merged ─────────

export const HISTORY_PAGE = 50;

export type HistoryEntry =
  | { source: "klecx"; at: string; entry: KlecxAuditEntry }
  | {
      source: "backoffice";
      at: string;
      entry: {
        id: string;
        action: string;
        adminName: string | null;
        permission: string | null;
        reason: string | null;
        result: string;
        approvalId: string | null;
      };
    };

export type HistoryCursor = { k?: string | null; b?: string | null };

/**
 * One page of the person's history, newest first: Klecx's `audit_logs` (what
 * they did and what admins did to them) and the backoffice's audit rows about
 * them (views, approvals, actions). Each source keeps its own cursor (`k`,
 * `b`); `next` is null when both are done.
 */
export async function getPersonHistory(
  actor: Actor,
  userId: string,
  cursor: HistoryCursor = {}
): Promise<{
  items: HistoryEntry[];
  next: { k: string | null; b: string | null } | null;
}> {
  await authorize(actor, "users.read", {
    action: "user.history_viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const klecx = await klecxFor(actor);
  const kDone = cursor.k === "";
  const [kPage, bRows] = await Promise.all([
    kDone
      ? { items: [] as KlecxAuditEntry[], nextCursor: null }
      : klecx.get(
          `${userPath(userId)}/audit?limit=${HISTORY_PAGE}${cursor.k ? `&cursor=${encodeURIComponent(cursor.k)}` : ""}`,
          klecxUserAuditPageSchema
        ),
    cursor.b === ""
      ? []
      : db.adminAuditLog.findMany({
          where: {
            targetType: "user",
            targetId: userId,
            ...(cursor.b ? { id: { lt: cursor.b } } : {}),
          },
          orderBy: { id: "desc" },
          take: HISTORY_PAGE + 1,
          include: { admin: { select: { name: true, email: true } } },
        }),
  ]);

  const kItems: HistoryEntry[] = kPage.items.map((entry) => ({
    source: "klecx",
    at: entry.createdAt,
    entry,
  }));
  const bItems: HistoryEntry[] = bRows.map((r) => {
    const meta = (r.metadata ?? {}) as Record<string, unknown>;
    return {
      source: "backoffice",
      at: r.createdAt.toISOString(),
      entry: {
        id: r.id,
        action: r.action,
        adminName: r.admin ? r.admin.name || r.admin.email : null,
        permission: r.permission,
        reason: r.reason,
        result: r.result,
        approvalId:
          typeof meta.approvalId === "string" ? meta.approvalId : null,
      },
    };
  });
  const merged = [...kItems, ...bItems].sort((a, b) =>
    a.at < b.at ? 1 : a.at > b.at ? -1 : 0
  );
  const items = merged.slice(0, HISTORY_PAGE);

  const takenK = items.filter((i) => i.source === "klecx");
  const takenB = items.filter((i) => i.source === "backoffice");
  // Klecx: the cursor is "after this id". All taken → Klecx's own next cursor.
  const nextK = kDone
    ? ""
    : takenK.length === kItems.length
      ? (kPage.nextCursor ?? "")
      : takenK.length > 0
        ? (takenK[takenK.length - 1]!.entry as KlecxAuditEntry).id
        : (cursor.k ?? null);
  const bMore = bRows.length > HISTORY_PAGE;
  const nextB =
    cursor.b === ""
      ? ""
      : takenB.length === bItems.length && !bMore
        ? ""
        : takenB.length > 0
          ? takenB[takenB.length - 1]!.entry.id
          : (cursor.b ?? null);
  return {
    items,
    next: nextK === "" && nextB === "" ? null : { k: nextK, b: nextB },
  };
}

// ── Sign-in IPs (four eyes, guide A3) ────────────────────────────────────────

export type IpRevealState = {
  active: { approvalId: string; validUntil: Date } | null;
  pending: { id: string; createdAt: Date; expiresAt: Date } | null;
};

/** The viewer's own reveal of this person: approved and running, or waiting. Null without `users.ip.request`. */
export async function getIpRevealState(
  actor: Actor,
  userId: string
): Promise<IpRevealState | null> {
  if (!hasPermission(actor.access, "users.ip.request")) return null;
  await expireApprovals();
  const [active, pending] = await Promise.all([
    activeIpReveal(actor.id, userId),
    db.approvalRequest.findFirst({
      where: {
        kind: "ip_reveal",
        requesterId: actor.id,
        targetUserId: userId,
        status: "PENDING",
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, expiresAt: true },
    }),
  ]);
  return {
    active: active?.validUntil
      ? { approvalId: active.id, validUntil: active.validUntil }
      : null,
    pending,
  };
}

/** Asks the Owner or an Admin to approve showing this person's sign-in IPs for an hour. */
export async function requestIpReveal(
  actor: Actor,
  userId: string,
  reason: string
) {
  checkUserId(userId);
  const state = await getIpRevealState(actor, userId);
  if (state?.active)
    throw new Refused("conflict", "You can already see these IP addresses.");
  if (state?.pending)
    throw new Refused(
      "conflict",
      "Your request is already waiting for approval."
    );
  return requestApproval(actor, {
    kind: "ip_reveal",
    targetUserId: userId,
    payload: {},
    reason,
  });
}

/**
 * The person's sessions with IP and browser, while the viewer's reveal is
 * approved and unexpired. Audited here (`user.ips_viewed` with the approval
 * id) and in Klecx (`ADMIN_VIEWED_IPS`).
 */
export async function getSignInIps(
  actor: Actor,
  userId: string
): Promise<{ ips: KlecxSignInIps; validUntil: Date }> {
  await authorize(actor, "users.ip.request", {
    action: "user.ips_viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const reveal = await activeIpReveal(actor.id, userId);
  if (!reveal?.validUntil)
    throw new Refused("forbidden", "No approved IP reveal for this person.");
  const klecx = await klecxFor(actor);
  const { data } = await klecx.request(
    "GET",
    `${userPath(userId)}/sign-in-ips`,
    klecxSignInIpsSchema,
    { ipReveal: { subject: userId, approvalId: reveal.id } }
  );
  await audit({
    adminId: actor.id,
    action: "user.ips_viewed",
    permission: "users.ip.request",
    targetType: "user",
    targetId: userId,
    metadata: { approvalId: reveal.id, sessions: data.items.length },
    result: "ok",
    requestId: actor.requestId,
    ip: actor.ip,
  });
  return { ips: data, validUntil: reveal.validUntil };
}

// ── Costs tab (moved here from Step 3.3) ─────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function getPersonCosts(
  actor: Actor,
  userId: string,
  range: { from?: string; to?: string } = {}
): Promise<KlecxUserCosts> {
  await authorize(actor, "costs.accounts", {
    action: "user.costs_viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const params = new URLSearchParams();
  if (range.from && DAY.test(range.from)) params.set("from", range.from);
  if (range.to && DAY.test(range.to)) params.set("to", range.to);
  const qs = params.toString();
  const klecx = await klecxFor(actor);
  return klecx.get(
    `${userPath(userId)}/costs${qs ? `?${qs}` : ""}`,
    klecxUserCostsSchema
  );
}
