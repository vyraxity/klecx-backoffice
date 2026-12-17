import "server-only";
import { randomUUID } from "node:crypto";
import type {
  CreditCategory,
  KlecxCreditHistory,
  KlecxUsageByMember,
  KlecxUsageSummary,
  KlecxUserCredits,
} from "@/lib/schemas/klecx/credits";
import { CREDIT_CATEGORIES } from "@/lib/schemas/klecx/credits";
import { CREDIT_ADJUST_HARD_LIMIT } from "@/lib/permissions/catalog";

/**
 * Step 5.2 — the fake Klecx's credit routes (used by `server/klecx/fake.ts`):
 * one balance and ledger per person, and Klecx's adjustment rules (top-up for
 * additions, never below 0, idempotent per key or approval, four eyes from
 * the token's `credits` claim).
 */

type Result =
  | { status: number; data: unknown }
  | {
      status: number;
      error: { code: string; message: string; details?: unknown };
    };

export type FakeCreditClaims = {
  sub: string;
  email: string;
  perms: string[];
  reason?: string;
  rid?: string;
  approvalId?: string;
  credits?: {
    limit: number | null;
    dailyLimit: number | null;
    approvedDelta?: number;
  };
};

type Ctx = {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  claims: FakeCreditClaims;
  idempotencyKey: string | null;
};

export type FakeCreditDeps = {
  /** null = no such person; else whether the account is deleted. */
  person(userId: string): { deleted: boolean } | null;
  /** Records the admin action in the person's history (like Klecx's `audit_logs`). */
  audit(userId: string, claims: FakeCreditClaims, action: string): void;
};

type LedgerRow = {
  id: string;
  at: string;
  type: "GRANT" | "ADJUST" | "SETTLE";
  reason: string | null;
  planDelta: number;
  topupDelta: number;
  planAfter: number;
  topupAfter: number;
  key: string;
  adminId?: string;
  approvalId?: string | null;
};

type Account = { plan: number; topup: number; ledger: LedgerRow[] };

const ok = (data: unknown, status = 200): Result => ({ status, data });
const fail = (
  status: number,
  code: string,
  message: string,
  details?: unknown
): Result => ({
  status,
  error: { code, message, ...(details !== undefined ? { details } : {}) },
});

let accounts = new Map<string, Account>();

function demoAccount(): Account {
  const at = new Date(Date.now() - 5 * 86_400_000).toISOString();
  return {
    plan: 640,
    topup: 0,
    ledger: [
      {
        id: "led_demo_usage",
        at: new Date().toISOString(),
        type: "SETTLE",
        reason: null,
        planDelta: -160,
        topupDelta: 0,
        planAfter: 640,
        topupAfter: 0,
        key: "demo-usage",
      },
      {
        id: "led_demo_grant",
        at,
        type: "GRANT",
        reason: "subscription.paid",
        planDelta: 800,
        topupDelta: 0,
        planAfter: 800,
        topupAfter: 0,
        key: "creem:paid:demo",
      },
    ],
  };
}

export function resetFakeCredits(demoUserId: string) {
  accounts = new Map([[demoUserId, demoAccount()]]);
}

/** Tests: a person's balance in the fake (creates the account). */
export function setFakeCredits(userId: string, plan: number, topup = 0) {
  accounts.set(userId, { plan, topup, ledger: [] });
}

export function fakeCreditsOf(
  userId: string
): { plan: number; topup: number; total: number } | null {
  const a = accounts.get(userId);
  return a ? { plan: a.plan, topup: a.topup, total: a.plan + a.topup } : null;
}

function startOfUtcDay(d: Date) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function adjustedToday(adminId: string): number {
  const since = startOfUtcDay(new Date());
  let total = 0;
  for (const a of accounts.values())
    for (const r of a.ledger)
      if (
        r.type === "ADJUST" &&
        r.adminId === adminId &&
        !r.approvalId &&
        Date.parse(r.at) >= since
      )
        total += Math.abs(r.planDelta + r.topupDelta);
  return total;
}

const HISTORY_LABEL: Record<string, string> = {
  "subscription.paid": "planAllowance",
  monthly_free: "signupGrant",
  free_monthly: "monthlyAllowance",
};

export function fakeCreditRoutes(
  deps: FakeCreditDeps
): Record<string, (ctx: Ctx) => Result> {
  const need = (userId: string): Result | Account => {
    if (!deps.person(userId)) return fail(404, "not_found", "User not found");
    return accounts.get(userId) ?? { plan: 0, topup: 0, ledger: [] };
  };
  const isResult = (x: Result | Account): x is Result => "status" in x;

  return {
    "GET /api/v1/admin/users/:id/credits": ({ params }) => {
      const a = need(params.id!);
      if (isResult(a)) return a;
      const has = accounts.has(params.id!);
      const data: KlecxUserCredits = {
        userId: params.id!,
        hasAccount: has,
        balance: { plan: a.plan, topup: a.topup, total: a.plan + a.topup },
        frozen: null,
        effectivePlan: has ? "LITE" : "FREE",
        allowance: {
          plan: has ? "LITE" : "FREE",
          credits: has ? 800 : 100,
          key: has ? "creem:paid:demo" : null,
          since: a.ledger.find((r) => r.type === "GRANT")?.at ?? null,
        },
        nextGrant: {
          kind: "none",
          amount: null,
          resetsAt: new Date(Date.now() + 25 * 86_400_000).toISOString(),
          explanation: has
            ? "Nothing is due now. The plan's credits are next set on the renewal date; monthly renewals are granted when Creem's payment webhook arrives."
            : "This person has no credit account yet (it is created with their first allowance).",
        },
        recent: a.ledger
          .filter((r) => r.type !== "SETTLE")
          .slice(0, 20)
          .map((r) => ({
            id: r.id,
            at: r.at,
            type: r.type,
            reason: r.reason,
            planDelta: r.planDelta,
            topupDelta: r.topupDelta,
            planAfter: r.planAfter,
            topupAfter: r.topupAfter,
          })),
      };
      return ok(data);
    },

    "GET /api/v1/admin/users/:id/credit-history": ({ params, query }) => {
      const a = need(params.id!);
      if (isResult(a)) return a;
      const type = query.get("type") ?? "all";
      const want = (r: LedgerRow) =>
        type === "all" ||
        (type === "usage" && r.type === "SETTLE") ||
        (type === "grants" && r.type === "GRANT") ||
        (type === "other" && r.type === "ADJUST");
      const data: KlecxCreditHistory = {
        entries: a.ledger.filter(want).map((r) => ({
          id: r.id,
          at: r.at,
          type:
            r.type === "SETTLE"
              ? "usage"
              : r.type === "GRANT"
                ? "grant"
                : "adjust",
          label:
            r.type === "SETTLE"
              ? "text"
              : r.type === "GRANT"
                ? (HISTORY_LABEL[r.reason ?? ""] ?? "grant")
                : "adjustment",
          amount: r.planDelta + r.topupDelta,
          balanceAfter: r.planAfter + r.topupAfter,
          modelKey: r.type === "SETTLE" ? "text-economy" : null,
          byOther: false,
        })),
        nextCursor: null,
      };
      return ok(data);
    },

    "GET /api/v1/admin/users/:id/usage/summary": ({ params, query }) => {
      const a = need(params.id!);
      if (isResult(a)) return a;
      if (!accounts.has(params.id!))
        return fail(404, "not_found", "Credit account not found");
      const used = -a.ledger
        .filter((r) => r.type === "SETTLE")
        .reduce((s, r) => s + r.planDelta + r.topupDelta, 0);
      const data: KlecxUsageSummary = {
        period: query.get("period") === "prev" ? "prev" : "current",
        periodStart: a.ledger.find((r) => r.type === "GRANT")?.at ?? null,
        periodEnd: null,
        hasPreviousPeriod: false,
        plan: "LITE",
        allowance: 800,
        used,
        remaining: a.plan,
        topup: a.topup,
        resetsAt: new Date(Date.now() + 25 * 86_400_000).toISOString(),
        byKind: [
          { kind: "text", credits: used },
          { kind: "asks", credits: 0 },
        ],
        webSearch: { credits: 0, searches: 0 },
        transcriptionSeconds: 0,
        byModel: used ? [{ modelKey: "text-economy", credits: used }] : [],
        generations: a.ledger.filter((r) => r.type === "SETTLE").length,
        dailyCap: { used: 0, cap: 400 },
      };
      return ok(data);
    },

    "GET /api/v1/admin/users/:id/usage/timeseries": ({ params }) => {
      const a = need(params.id!);
      if (isResult(a)) return a;
      if (!accounts.has(params.id!))
        return fail(404, "not_found", "Credit account not found");
      const today = startOfUtcDay(new Date());
      const points = Array.from({ length: 30 }, (_, i) => {
        const day = new Date(today - (29 - i) * 86_400_000)
          .toISOString()
          .slice(0, 10);
        const credits = a.ledger
          .filter((r) => r.type === "SETTLE" && r.at.slice(0, 10) === day)
          .reduce((s, r) => s - (r.planDelta + r.topupDelta), 0);
        return { day, credits, generations: credits ? 1 : 0 };
      });
      return ok({ points });
    },

    "GET /api/v1/admin/users/:id/usage/by-member": ({ params, claims }) => {
      const a = need(params.id!);
      if (isResult(a)) return a;
      const used = -a.ledger
        .filter((r) => r.type === "SETTLE")
        .reduce((s, r) => s + r.planDelta + r.topupDelta, 0);
      const pii = claims.perms.includes("users.pii");
      const data: KlecxUsageByMember = {
        members: used
          ? [
              {
                userId: params.id!,
                name: pii ? "Demo Person" : null,
                username: pii ? "demo" : null,
                isAccountOwner: true,
                prompts: used,
                asks: 0,
                other: 0,
                total: used,
              },
            ]
          : [],
      };
      return ok(data);
    },

    "POST /api/v1/admin/users/:id/credits/adjust": ({
      params,
      body,
      claims,
      idempotencyKey,
    }) => {
      const p = deps.person(params.id!);
      if (!p) return fail(404, "not_found", "User not found");
      if (p.deleted)
        return fail(409, "account_deleted", "This account is deleted");
      const b = body as
        { delta?: unknown; reason?: unknown; category?: unknown } | undefined;
      const delta = typeof b?.delta === "number" ? b.delta : NaN;
      if (
        !Number.isInteger(delta) ||
        delta === 0 ||
        typeof b?.reason !== "string" ||
        !(CREDIT_CATEGORIES as readonly string[]).includes(String(b?.category))
      )
        return fail(422, "validation_error", "Invalid input");
      const category = b!.category as CreditCategory;
      if (!idempotencyKey)
        return fail(
          400,
          "idempotency_key_required",
          "An Idempotency-Key header is required"
        );
      const a = accounts.get(params.id!);
      if (!a) return fail(404, "not_found", "Credit account not found");

      const c = claims.credits;
      const approval =
        claims.approvalId && c?.approvedDelta !== undefined
          ? { id: claims.approvalId, delta: c.approvedDelta }
          : null;
      const size = Math.abs(delta);
      if (approval) {
        if (approval.delta !== delta)
          return fail(
            403,
            "approval_mismatch",
            "The approved change is different from this one"
          );
      } else {
        const limit = c?.limit ?? null;
        const dailyLimit = c?.dailyLimit ?? null;
        const usedToday = dailyLimit !== null ? adjustedToday(claims.sub) : 0;
        const overLimit =
          limit === null || size > limit || size > CREDIT_ADJUST_HARD_LIMIT;
        const overDaily = dailyLimit !== null && usedToday + size > dailyLimit;
        if (overLimit || overDaily)
          return fail(
            403,
            "approval_required",
            "This adjustment needs a second staff member's approval",
            {
              limit,
              dailyLimit,
              usedToday,
              hardLimit: CREDIT_ADJUST_HARD_LIMIT,
              reason: overLimit ? "over_limit" : "over_daily_limit",
            }
          );
      }

      const key = approval
        ? `admin:approval:${approval.id}`
        : `admin:adjust:${claims.sub}:${idempotencyKey}`;
      const replay = a.ledger.find((r) => r.key === key);
      const answer = (row: LedgerRow, replayed: boolean) =>
        ok({
          ledgerId: row.id,
          delta,
          category,
          balance: { plan: a.plan, topup: a.topup, total: a.plan + a.topup },
          replayed,
          approvalId: approval?.id ?? null,
        });
      if (replay) return answer(replay, true);
      if (delta < 0 && a.plan + a.topup < size)
        return fail(
          409,
          "insufficient_balance",
          "The balance is smaller than the credits to remove",
          { balance: a.plan + a.topup }
        );

      let planDelta = 0;
      let topupDelta = 0;
      if (delta > 0) topupDelta = delta;
      else {
        planDelta = -Math.min(a.plan, size);
        topupDelta = -(size + planDelta);
      }
      a.plan += planDelta;
      a.topup += topupDelta;
      const row: LedgerRow = {
        id: `led_${randomUUID().slice(0, 12)}`,
        at: new Date().toISOString(),
        type: "ADJUST",
        reason: `admin_adjust:${category}`,
        planDelta,
        topupDelta,
        planAfter: a.plan,
        topupAfter: a.topup,
        key,
        adminId: claims.sub,
        approvalId: approval?.id ?? null,
      };
      a.ledger.unshift(row);
      deps.audit(params.id!, claims, "ADMIN_ADJUST_CREDITS");
      return answer(row, false);
    },
  };
}
