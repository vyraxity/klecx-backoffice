import "server-only";
import type { FakeCreditClaims } from "@/server/klecx/fake-credits";
import type { KlecxBillingEvent, KlecxBillingEventDetail } from "@/lib/schemas/klecx/billing-events";

/**
 * Step 5.3 — the fake Klecx's billing event routes (used by
 * `server/klecx/fake.ts`): a handful of stored events and checkouts, Klecx's
 * "needs attention" rule, and a re-run that follows Klecx's refusals
 * (PROCESSED never re-run; a person only for an event that matched nobody;
 * a checkout that exists again finds its person).
 */

type Result =
  | { status: number; data: unknown }
  | { status: number; error: { code: string; message: string; details?: unknown } };

type Ctx = {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  claims: FakeCreditClaims;
  idempotencyKey: string | null;
};

export type FakeBillingDeps = {
  person(userId: string): { email: string; deleted: boolean } | null;
  audit(userId: string, claims: FakeCreditClaims, action: string): void;
};

export type FakeBillingEvent = {
  id: string;
  providerEventId: string;
  type: string;
  status: "RECEIVED" | "PROCESSED" | "IGNORED" | "FAILED";
  error: string | null;
  userId: string | null;
  receivedAt: string;
  processedAt: string | null;
  requestId: string | null;
  customerId: string | null;
  customerEmail: string | null;
  subscriptionId: string | null;
  transactionId: string | null;
};

export type FakeCheckout = {
  id: string;
  userId: string;
  plan: string;
  interval: "month" | "year";
  createdAt: string;
  consentVersion: string | null;
};

const ok = (data: unknown, status = 200): Result => ({ status, data });
const fail = (status: number, code: string, message: string): Result => ({ status, error: { code, message } });

export const FAKE_ATTENTION_REASONS = [
  "user_not_found",
  "unknown_product",
  "other_subscription",
  "refund_without_grant",
  "refunded_before_paid",
  "malformed_refund",
];
const STUCK_MS = 10 * 60 * 1000;
const ACTIVATING = new Set(["checkout.completed", "subscription.active", "subscription.trialing", "subscription.paid"]);

let events = new Map<string, FakeBillingEvent>();
let checkouts = new Map<string, FakeCheckout>();
let reruns: { eventId: string; key: string | null; result: Record<string, unknown>; at: string; adminId: string; adminEmail: string; forUserId: string | null }[] = [];

function demo(demoUserId: string) {
  const day = 86_400_000;
  const at = (ago: number) => new Date(Date.now() - ago).toISOString();
  const co: FakeCheckout[] = [
    { id: "co_demo_paid", userId: demoUserId, plan: "STANDARD", interval: "month", createdAt: at(40 * day), consentVersion: "2026-11-21" },
    { id: "co_demo_open", userId: demoUserId, plan: "PRO", interval: "year", createdAt: at(2 * day), consentVersion: "2026-11-21" },
  ];
  const ev: FakeBillingEvent[] = [
    {
      id: "bev_demo_paid",
      providerEventId: "evt_demo_paid",
      type: "checkout.completed",
      status: "PROCESSED",
      error: null,
      userId: demoUserId,
      receivedAt: at(40 * day - 60_000),
      processedAt: at(40 * day - 59_000),
      requestId: "co_demo_paid",
      customerId: "cust_demo",
      customerEmail: "demo.person@example.com",
      subscriptionId: "sub_demo",
      transactionId: "tx_demo_1",
    },
    {
      id: "bev_demo_unmatched",
      providerEventId: "evt_demo_unmatched",
      type: "subscription.paid",
      status: "IGNORED",
      error: "user_not_found",
      userId: null,
      receivedAt: at(day),
      processedAt: at(day),
      requestId: null,
      customerId: "cust_demo_link",
      customerEmail: "demo.person@example.com",
      subscriptionId: "sub_demo_link",
      transactionId: "tx_demo_link",
    },
    {
      id: "bev_demo_failed",
      providerEventId: "evt_demo_failed",
      type: "subscription.update",
      status: "FAILED",
      error: "Error: simulated handler failure",
      userId: demoUserId,
      receivedAt: at(3 * 3_600_000),
      processedAt: null,
      requestId: null,
      customerId: "cust_demo",
      customerEmail: "demo.person@example.com",
      subscriptionId: "sub_demo",
      transactionId: null,
    },
  ];
  return { co, ev };
}

export function resetFakeBillingEvents(demoUserId: string) {
  const d = demo(demoUserId);
  events = new Map(d.ev.map((e) => [e.id, e]));
  checkouts = new Map(d.co.map((c) => [c.id, c]));
  reruns = [];
}

export function addFakeBillingEvent(e: Partial<FakeBillingEvent> & { id: string }): FakeBillingEvent {
  const full: FakeBillingEvent = {
    providerEventId: `evt_${e.id}`,
    type: "subscription.paid",
    status: "IGNORED",
    error: "user_not_found",
    userId: null,
    receivedAt: new Date().toISOString(),
    processedAt: new Date().toISOString(),
    requestId: null,
    customerId: null,
    customerEmail: null,
    subscriptionId: null,
    transactionId: null,
    ...e,
  };
  events.set(full.id, full);
  return full;
}

export function addFakeCheckout(c: Partial<FakeCheckout> & { id: string; userId: string }) {
  checkouts.set(c.id, { plan: "LITE", interval: "month", createdAt: new Date().toISOString(), consentVersion: null, ...c });
}

export const fakeBillingEvent = (id: string) => events.get(id) ?? null;

function needsAttention(e: FakeBillingEvent, now: number): boolean {
  if (e.status === "FAILED") return true;
  if (e.status === "IGNORED") return FAKE_ATTENTION_REASONS.includes(e.error ?? "");
  if (e.status === "RECEIVED") return Date.parse(e.receivedAt) < now - STUCK_MS;
  return false;
}

function view(e: FakeBillingEvent, now = Date.now()): KlecxBillingEvent {
  return {
    id: e.id,
    provider: "creem",
    providerEventId: e.providerEventId,
    type: e.type,
    status: e.status,
    reason: e.status === "IGNORED" ? e.error : null,
    error: e.status === "FAILED" ? e.error : null,
    userId: e.userId,
    receivedAt: e.receivedAt,
    processedAt: e.processedAt,
    requestId: e.requestId,
    providerCustomerId: e.customerId,
    providerSubscriptionId: e.subscriptionId,
    transactionId: e.transactionId,
    needsAttention: needsAttention(e, now),
    actions: { rerun: e.status !== "PROCESSED", rerunForPerson: e.status === "IGNORED" && e.error === "user_not_found" },
  };
}

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain.slice(0, 1)}•••`;
}

export function fakeBillingEventRoutes(deps: FakeBillingDeps): Record<string, (ctx: Ctx) => Result> {
  return {
    "GET /api/v1/admin/billing-events": ({ query }) => {
      const now = Date.now();
      const limit = Math.min(Math.max(Number(query.get("limit") ?? 50) || 50, 1), 100);
      const attention = query.get("attention") === "1" || query.get("attention") === "true";
      const status = query.get("status");
      const type = query.get("type");
      const reason = query.get("reason");
      const userId = query.get("userId");
      const all = [...events.values()]
        .filter((e) => (!attention || needsAttention(e, now)) && (!status || e.status === status))
        .filter((e) => (!type || e.type === type) && (!reason || e.error === reason) && (!userId || e.userId === userId))
        .sort((a, b) => (a.receivedAt === b.receivedAt ? b.id.localeCompare(a.id) : b.receivedAt.localeCompare(a.receivedAt)));
      let start = 0;
      const cursor = query.get("cursor");
      if (cursor) {
        const i = all.findIndex((e) => e.id === cursor);
        if (i < 0) return fail(400, "invalid_cursor", "Unknown cursor");
        start = i + 1;
      }
      const page = all.slice(start, start + limit);
      return ok({
        items: page.map((e) => view(e, now)),
        nextCursor: start + limit < all.length ? page[page.length - 1]!.id : null,
        attentionCount: [...events.values()].filter((e) => needsAttention(e, now)).length,
        attentionReasons: FAKE_ATTENTION_REASONS,
        types: [...new Set([...events.values()].map((e) => e.type))].sort(),
      });
    },

    "GET /api/v1/admin/billing-events/:id": ({ params, claims }) => {
      const e = events.get(params.id!);
      if (!e) return fail(404, "not_found", "Billing event not found");
      const pii = claims.perms.includes("users.pii");
      const v = view(e);
      const co = e.requestId ? checkouts.get(e.requestId) : undefined;
      const suggested =
        v.actions.rerunForPerson && e.customerEmail
          ? [...fakePeopleByEmail(deps, e.customerEmail)].map((userId) => ({
              userId,
              email: pii ? e.customerEmail! : maskEmail(e.customerEmail!),
              emailMasked: !pii,
            }))
          : [];
      const data: KlecxBillingEventDetail = {
        ...v,
        payload: {
          id: e.providerEventId,
          eventType: e.type,
          created_at: Date.parse(e.receivedAt),
          object: {
            ...(e.requestId ? { request_id: e.requestId } : {}),
            ...(e.subscriptionId ? { id: e.subscriptionId } : {}),
            customer: {
              id: e.customerId,
              email: e.customerEmail ? (pii ? e.customerEmail : maskEmail(e.customerEmail)) : null,
              name: pii ? "Demo Person" : "•••",
            },
            ...(e.transactionId ? { last_transaction: { id: e.transactionId, amount_paid: 2000, tax_amount: 0 } } : {}),
          },
        },
        payloadMasked: !pii,
        checkout: co ? { id: co.id, userId: co.userId, plan: co.plan, interval: co.interval, createdAt: co.createdAt } : null,
        suggestedUsers: suggested,
        reruns: reruns
          .filter((r) => r.eventId === e.id)
          .reverse()
          .map((r, i) => ({
            id: `rr_${e.id}_${i}`,
            adminId: r.adminId,
            adminEmail: r.adminEmail,
            previousStatus: String(r.result.previousStatus),
            status: String(r.result.status),
            outcomeReason: (r.result.outcomeReason as string | null) ?? null,
            forUserId: r.forUserId,
            createdAt: r.at,
          })),
      };
      return ok(data);
    },

    "POST /api/v1/admin/billing-events/:id/rerun": ({ params, body, claims, idempotencyKey }) => {
      const e = events.get(params.id!);
      if (!e) return fail(404, "not_found", "Billing event not found");
      if (!claims.reason?.trim()) return fail(400, "reason_required", "A reason is required");
      const earlier = reruns.find((r) => r.eventId === e.id && idempotencyKey && r.key === idempotencyKey);
      if (earlier) return ok({ ...earlier.result, event: view(e), repeated: true });
      const b = (body ?? {}) as { userId?: unknown };
      const forUserId = typeof b.userId === "string" ? b.userId : null;
      if (e.status === "PROCESSED") return fail(409, "event_already_processed", "This event was already applied");
      if (forUserId) {
        const p = deps.person(forUserId);
        if (!p) return fail(404, "not_found", "User not found");
        if (p.deleted) return fail(409, "account_deleted", "This account is deleted");
        if (!(e.status === "IGNORED" && e.error === "user_not_found"))
          return fail(409, "event_already_matched", "Only an event that matched nobody can be applied to a person");
      }
      const previousStatus = e.status;
      const previousReason = e.error;
      const found = e.userId ?? (e.requestId ? (checkouts.get(e.requestId)?.userId ?? null) : null) ?? forUserId;
      if (found) {
        e.status = "PROCESSED";
        e.error = null;
        e.userId = found;
      }
      e.processedAt = new Date().toISOString();
      const result = {
        previousStatus,
        previousReason,
        status: e.status,
        outcomeReason: e.error,
        changed: e.status !== previousStatus || e.error !== previousReason,
        repeated: false,
      };
      reruns.push({
        eventId: e.id,
        key: idempotencyKey,
        result,
        at: new Date().toISOString(),
        adminId: claims.sub,
        adminEmail: claims.email,
        forUserId: forUserId && found === forUserId ? forUserId : null,
      });
      if (e.userId) deps.audit(e.userId, claims, "ADMIN_RERUN_BILLING_EVENT");
      return ok({ ...result, event: view(e) });
    },

    "GET /api/v1/admin/users/:id/checkouts": ({ params }) => {
      const p = deps.person(params.id!);
      if (!p) return fail(404, "not_found", "User not found");
      const now = Date.now();
      const mine = [...checkouts.values()]
        .filter((c) => c.userId === params.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const linked = new Set<string>();
      const items = mine.map((c) => {
        const evs = [...events.values()].filter((e) => e.requestId === c.id).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
        evs.forEach((e) => linked.add(e.id));
        const state = evs.some((e) => e.status === "PROCESSED" && ACTIVATING.has(e.type))
          ? "active"
          : evs.some((e) => needsAttention(e, now))
            ? "needs_attention"
            : evs.length
              ? "received"
              : now - Date.parse(c.createdAt) < 86_400_000
                ? "pending"
                : "no_payment";
        return {
          id: c.id,
          plan: c.plan,
          interval: c.interval,
          providerCheckoutId: null,
          createdAt: c.createdAt,
          consent: c.consentVersion ? { version: c.consentVersion, createdAt: c.createdAt } : null,
          state,
          events: evs.map((e) => view(e, now)),
        };
      });
      const email = p.email.toLowerCase();
      return ok({
        userId: params.id,
        checkouts: items,
        unmatchedEvents: [...events.values()]
          .filter((e) => !linked.has(e.id) && e.status === "IGNORED" && e.error === "user_not_found" && e.customerEmail?.toLowerCase() === email)
          .map((e) => view(e, now)),
      });
    },
  };
}

function* fakePeopleByEmail(deps: FakeBillingDeps, email: string) {
  // The fake knows people only by id: the demo walkthrough matches the demo person.
  for (const id of ["usr_demo"]) {
    const p = deps.person(id);
    if (p && !p.deleted && p.email.toLowerCase() === email.toLowerCase()) yield id;
  }
}
