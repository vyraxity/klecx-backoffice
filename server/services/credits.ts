import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import {
  authorize,
  hasPermission,
  Refused,
  type Actor,
} from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import { consumeApproval, requestApproval } from "@/server/services/approvals";
import { CREDIT_ADJUST_HARD_LIMIT } from "@/lib/permissions/catalog";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import {
  CREDIT_CATEGORIES,
  CREDIT_HISTORY_TYPES,
  klecxAdjustCreditsSchema,
  klecxCreditHistorySchema,
  klecxUsageByMemberSchema,
  klecxUsageSummarySchema,
  klecxUsageTimeseriesSchema,
  klecxUserCreditsSchema,
  type CreditCategory,
  type CreditHistoryType,
  type KlecxCreditHistory,
  type KlecxUsageByMember,
  type KlecxUsageSummary,
  type KlecxUsageTimeseries,
  type KlecxUserCredits,
} from "@/lib/schemas/klecx/credits";

/**
 * Credits (guide Step 5.2, `ADMIN_CONSOLE.md` §3, §7, §16).
 *
 * - Reads (`credits.read`): the balance and "why", the history, the usage
 *   views. Klecx answers them read-only.
 * - **Adjust credits** (`credits.adjust`): within the admin's role limit
 *   (per adjustment, and per UTC day for roles that have one) it runs at
 *   once; above it, or above 5,000 credits for anyone, it becomes a four-eyes
 *   **approval request** (guide A3), and the requester or the approver later
 *   presses **Run** (`runApprovedAdjustment()`), which consumes the approval
 *   and sends Klecx the approved id and delta. Klecx checks all of it again
 *   from the token's `credits` claim.
 * - **Adjustments page**: every adjustment made from the backoffice, read
 *   from this app's own audit log (`user.credits_adjusted`).
 */

export const ADJUST_ACTION = "user.credits_adjusted";
export const MAX_ADJUSTMENT = 1_000_000;

function checkUserId(userId: string) {
  if (!KLECX_USER_ID.test(userId))
    throw new Refused("not_found", "Unknown person.");
}

const userPath = (userId: string, rest: string) =>
  `/api/v1/admin/users/${encodeURIComponent(userId)}/${rest}`;

// ── reads ───────────────────────────────────────────────────────────────────

export async function getCredits(
  actor: Actor,
  userId: string
): Promise<KlecxUserCredits> {
  await authorize(actor, "credits.read", {
    action: "user.credits_viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  return (await klecxFor(actor)).get(
    userPath(userId, "credits"),
    klecxUserCreditsSchema
  );
}

export type HistoryFilters = { type: CreditHistoryType; cursor?: string };

export function parseHistoryFilters(
  sp: Record<string, string | string[] | undefined>
): HistoryFilters {
  const one = (k: string) =>
    typeof sp[k] === "string" ? (sp[k] as string) : undefined;
  const type = one("type");
  const cursor = one("cursor");
  return {
    type:
      type && (CREDIT_HISTORY_TYPES as readonly string[]).includes(type)
        ? (type as CreditHistoryType)
        : "all",
    ...(cursor && /^[A-Za-z0-9_-]{1,200}$/.test(cursor) ? { cursor } : {}),
  };
}

export async function getCreditHistory(
  actor: Actor,
  userId: string,
  filters: HistoryFilters & { limit?: number }
): Promise<KlecxCreditHistory> {
  await authorize(actor, "credits.read", {
    action: "user.credit_history_viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const qs = new URLSearchParams();
  if (filters.type !== "all") qs.set("type", filters.type);
  if (filters.cursor) qs.set("cursor", filters.cursor);
  if (filters.limit) qs.set("limit", String(filters.limit));
  return (await klecxFor(actor)).get(
    `${userPath(userId, "credit-history")}${qs.size ? `?${qs}` : ""}`,
    klecxCreditHistorySchema
  );
}

export async function getUsage(
  actor: Actor,
  userId: string,
  period: "current" | "prev"
): Promise<{
  summary: KlecxUsageSummary;
  timeseries: KlecxUsageTimeseries;
  members: KlecxUsageByMember;
}> {
  await authorize(actor, "credits.read", {
    action: "user.usage_viewed",
    targetType: "user",
    targetId: userId,
  });
  checkUserId(userId);
  const klecx = await klecxFor(actor);
  const q = period === "prev" ? "?period=prev" : "";
  const [summary, timeseries, members] = await Promise.all([
    klecx.get(
      `${userPath(userId, "usage/summary")}${q}`,
      klecxUsageSummarySchema
    ),
    klecx.get(userPath(userId, "usage/timeseries"), klecxUsageTimeseriesSchema),
    klecx.get(
      `${userPath(userId, "usage/by-member")}${q}`,
      klecxUsageByMemberSchema
    ),
  ]);
  return { summary, timeseries, members };
}

// ── adjusting ───────────────────────────────────────────────────────────────

function startOfUtcDay(d: Date) {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  );
}

/** Credits this admin adjusted today (UTC) without an approval, either way (from this app's audit log). */
export async function adjustedToday(
  adminId: string,
  now = new Date()
): Promise<number> {
  const rows = await db.$queryRaw<{ total: bigint | number | null }[]>`
    SELECT SUM(ABS((metadata->>'delta')::bigint)) AS total
    FROM admin_audit_log
    WHERE action = ${ADJUST_ACTION}
      AND admin_id = ${adminId}
      AND result = 'ok'
      AND created_at >= ${startOfUtcDay(now)}
      AND (metadata->>'approvalId') IS NULL
  `;
  return Number(rows[0]?.total ?? 0);
}

export type AdjustDecision =
  | { needsApproval: false }
  | {
      needsApproval: true;
      why: "no_limit" | "over_limit" | "over_hard_limit" | "over_daily_limit";
    };

/** Whether this admin can run `delta` at once (guide A3). Pure, given today's total. */
export function adjustDecision(
  access: {
    creditAdjustLimit: number | null;
    creditAdjustDailyLimit: number | null;
  },
  delta: number,
  usedToday: number
): AdjustDecision {
  const size = Math.abs(delta);
  if (size > CREDIT_ADJUST_HARD_LIMIT)
    return { needsApproval: true, why: "over_hard_limit" };
  if (access.creditAdjustLimit === null)
    return { needsApproval: true, why: "no_limit" };
  if (size > access.creditAdjustLimit)
    return { needsApproval: true, why: "over_limit" };
  if (
    access.creditAdjustDailyLimit !== null &&
    usedToday + size > access.creditAdjustDailyLimit
  )
    return { needsApproval: true, why: "over_daily_limit" };
  return { needsApproval: false };
}

export type AdjustRequest = {
  userId: string;
  delta: number;
  category: CreditCategory;
  reason: string;
  idempotencyKey?: string;
};

export type AdjustOutcome =
  | { kind: "done"; message: string; balance: number }
  | { kind: "approval_requested"; message: string; approvalId: string };

function cleanInput(req: AdjustRequest) {
  checkUserId(req.userId);
  const delta = Number(req.delta);
  if (
    !Number.isInteger(delta) ||
    delta === 0 ||
    Math.abs(delta) > MAX_ADJUSTMENT
  )
    throw new Refused(
      "invalid",
      `Give a whole number of credits, not 0, at most ${MAX_ADJUSTMENT.toLocaleString("en-US")} either way.`
    );
  if (!(CREDIT_CATEGORIES as readonly string[]).includes(req.category))
    throw new Refused("invalid", "Choose a category.");
  const reason = typeof req.reason === "string" ? req.reason.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX)
    throw new Refused(
      "invalid",
      `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`
    );
  return { delta, category: req.category, reason };
}

const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("en-US")}`;

/**
 * Adjust credits: at once within the admin's limits, otherwise an approval
 * request (nothing changes until another staff member approves and it's run).
 */
export async function adjustCredits(
  actor: Actor,
  req: AdjustRequest
): Promise<AdjustOutcome> {
  await authorize(actor, "credits.adjust", {
    action: ADJUST_ACTION,
    targetType: "user",
    targetId: req.userId,
  });
  const { delta, category, reason } = cleanInput(req);
  const usedToday =
    actor.access.creditAdjustDailyLimit !== null
      ? await adjustedToday(actor.id)
      : 0;
  const decision = adjustDecision(actor.access, delta, usedToday);

  if (decision.needsApproval) {
    const { id } = await requestApproval(actor, {
      kind: "credit_adjustment",
      targetUserId: req.userId,
      payload: { delta, category },
      reason,
    });
    return {
      kind: "approval_requested",
      approvalId: id,
      message: `${signed(delta)} credits is above what you can adjust alone, so it was sent for approval. Once another staff member approves it, you or they can run it from Approvals (within 24 hours).`,
    };
  }

  const klecx = await klecxFor(actor);
  const result = await klecx.request(
    "POST",
    userPath(req.userId, "credits/adjust"),
    klecxAdjustCreditsSchema,
    {
      body: { delta, reason, category },
      creditAdjust: {},
      write: {
        idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
        reason,
        audit: {
          action: ADJUST_ACTION,
          targetType: "user",
          targetId: req.userId,
          metadata: { delta, category },
        },
      },
    }
  );
  return {
    kind: "done",
    balance: result.data.balance.total,
    message: result.data.replayed
      ? "This adjustment had already been made; nothing changed."
      : `${signed(delta)} credits applied. New balance: ${result.data.balance.total.toLocaleString("en-US")}.`,
  };
}

/**
 * Runs an approved adjustment (guide A3): once, within 24 h of the approval,
 * by the requester or the approver. The approval is consumed in the same
 * transaction that waits for Klecx, so a failed call leaves it unused; the
 * idempotency key is the approval's, and Klecx keys the ledger row by the
 * approval id, so a retry after a lost answer can't add the credits twice.
 */
export async function runApprovedAdjustment(
  actor: Actor,
  approvalId: string
): Promise<AdjustOutcome> {
  const approval = await db.approvalRequest.findUnique({
    where: { id: approvalId },
    select: { id: true, kind: true, targetUserId: true, reason: true },
  });
  if (!approval || approval.kind !== "credit_adjustment")
    throw new Refused("not_found", "No matching approval.");
  await authorize(actor, "credits.adjust", {
    action: ADJUST_ACTION,
    targetType: "user",
    targetId: approval.targetUserId,
  });

  return db.$transaction(
    async (tx) => {
      const payload = await consumeApproval(tx, actor, {
        approvalId,
        kind: "credit_adjustment",
        targetUserId: approval.targetUserId,
      });
      const delta = Number(payload.delta);
      const category = String(payload.category) as CreditCategory;
      if (
        !Number.isInteger(delta) ||
        delta === 0 ||
        !(CREDIT_CATEGORIES as readonly string[]).includes(category)
      )
        throw new Refused(
          "invalid",
          "This approval doesn't hold a valid adjustment."
        );
      const klecx = await klecxFor(actor);
      const result = await klecx.request(
        "POST",
        userPath(approval.targetUserId, "credits/adjust"),
        klecxAdjustCreditsSchema,
        {
          body: { delta, reason: approval.reason, category },
          creditAdjust: { approval: { id: approvalId, delta } },
          write: {
            idempotencyKey: `approval-${approvalId}`,
            reason: approval.reason,
            audit: {
              action: ADJUST_ACTION,
              targetType: "user",
              targetId: approval.targetUserId,
              metadata: { delta, category, approvalId },
            },
          },
        }
      );
      return {
        kind: "done" as const,
        balance: result.data.balance.total,
        message: `${signed(delta)} credits applied (approved). New balance: ${result.data.balance.total.toLocaleString("en-US")}.`,
      };
    },
    // Klecx may take up to its 10 s timeout.
    { timeout: 30_000, maxWait: 10_000 }
  );
}

/** Credit-adjustment requests about this person that are still waiting or can be run. */
export async function openAdjustmentRequests(actor: Actor, userId: string) {
  if (!hasPermission(actor.access, "credits.read")) return [];
  const now = new Date();
  const rows = await db.approvalRequest.findMany({
    where: {
      kind: "credit_adjustment",
      targetUserId: userId,
      OR: [
        { status: "PENDING", expiresAt: { gt: now } },
        { status: "APPROVED", validUntil: { gt: now } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    include: { requester: { select: { name: true, email: true } } },
  });
  return rows.map((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      status: r.status,
      delta: Number(p.delta ?? 0),
      category: String(p.category ?? "other"),
      reason: r.reason,
      requester: r.requester.name || r.requester.email,
      createdAt: r.createdAt,
      validUntil: r.validUntil,
      canRun:
        r.status === "APPROVED" &&
        hasPermission(actor.access, "credits.adjust") &&
        (r.requesterId === actor.id || r.deciderId === actor.id),
    };
  });
}

// ── Billing → Adjustments ───────────────────────────────────────────────────

export type AdjustmentRow = {
  id: string;
  at: Date;
  userId: string;
  delta: number;
  category: string;
  reason: string | null;
  approvalId: string | null;
  admin: { id: string | null; name: string };
};

export type AdjustmentMonth = {
  month: string;
  /** Net credits per category (added minus removed), and the count. */
  byCategory: Record<
    string,
    { net: number; added: number; removed: number; count: number }
  >;
  total: { net: number; added: number; removed: number; count: number };
};

/** Months shown on the Adjustments page (the current one and the 11 before it). */
export const ADJUSTMENT_MONTHS = 12;

/**
 * Every adjustment made from the backoffice (successful rows of this app's
 * audit log), newest first, and monthly totals per category (UTC months).
 */
export async function listAdjustments(
  actor: Actor,
  opts: { cursor?: string; limit?: number } = {}
): Promise<{
  items: AdjustmentRow[];
  nextCursor: string | null;
  months: AdjustmentMonth[];
}> {
  await authorize(actor, "credits.read", {
    action: "credits.adjustments_listed",
  });
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const cursor =
    opts.cursor && /^[0-9a-f-]{36}$/.test(opts.cursor)
      ? opts.cursor
      : undefined;
  const rows = await db.adminAuditLog.findMany({
    where: {
      action: ADJUST_ACTION,
      result: "ok",
      ...(cursor ? { id: { lt: cursor } } : {}),
    },
    orderBy: { id: "desc" },
    take: limit + 1,
    include: { admin: { select: { name: true, email: true } } },
  });
  const page = rows.slice(0, limit);
  const items = page.map((r) => {
    const m = (r.metadata ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      at: r.createdAt,
      userId: r.targetId ?? "",
      delta: Number(m.delta ?? 0),
      category: typeof m.category === "string" ? m.category : "other",
      reason: r.reason,
      approvalId: typeof m.approvalId === "string" ? m.approvalId : null,
      admin: {
        id: r.adminId,
        name: r.admin ? r.admin.name || r.admin.email : "System",
      },
    };
  });

  const now = new Date();
  const since = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() - (ADJUSTMENT_MONTHS - 1),
      1
    )
  );
  const sums = await db.$queryRaw<
    {
      month: string;
      category: string | null;
      added: bigint | number | null;
      removed: bigint | number | null;
      count: bigint | number;
    }[]
  >`
    SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month,
           metadata->>'category' AS category,
           SUM(GREATEST((metadata->>'delta')::bigint, 0)) AS added,
           SUM(GREATEST(-(metadata->>'delta')::bigint, 0)) AS removed,
           COUNT(*) AS count
    FROM admin_audit_log
    WHERE action = ${ADJUST_ACTION} AND result = 'ok' AND created_at >= ${since}
    GROUP BY 1, 2
    ORDER BY 1 DESC
  `;
  const byMonth = new Map<string, AdjustmentMonth>();
  for (const s of sums) {
    const month = byMonth.get(s.month) ?? {
      month: s.month,
      byCategory: {},
      total: { net: 0, added: 0, removed: 0, count: 0 },
    };
    const added = Number(s.added ?? 0);
    const removed = Number(s.removed ?? 0);
    const count = Number(s.count);
    month.byCategory[s.category ?? "other"] = {
      net: added - removed,
      added,
      removed,
      count,
    };
    month.total = {
      net: month.total.net + added - removed,
      added: month.total.added + added,
      removed: month.total.removed + removed,
      count: month.total.count + count,
    };
    byMonth.set(s.month, month);
  }
  return {
    items,
    nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
    months: [...byMonth.values()].sort((a, b) =>
      b.month.localeCompare(a.month)
    ),
  };
}
