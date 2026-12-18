import "server-only";
import type { AlertState, KlecxAlert } from "@/lib/schemas/klecx/alerts";

/**
 * Step 6.3 — fake Klecx's alerts inbox (`GET /api/v1/admin/alerts`,
 * `POST …/:id/acknowledge`, `POST …/:id/snooze`, `POST …/alerts/run`,
 * `POST /api/v1/admin/monitoring/test-error`), used by `server/klecx/fake.ts`.
 * States follow Klecx's rules (`server/services/admin-alerts.ts` there):
 * snoozed while `snoozedUntil` is ahead, else cleared, else acknowledged/open.
 */

type Result =
  | { status: number; data: unknown }
  | { status: number; error: { code: string; message: string; details?: unknown } };

type Ctx = {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  claims: { sub: string };
};

export type FakeAlert = Omit<KlecxAlert, "state">;

const HOUR = 60 * 60_000;

function demoAlerts(now = Date.now()): FakeAlert[] {
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const base = {
    lastSentAt: null,
    clearedAt: null,
    acknowledgedAt: null,
    acknowledgedByAdminId: null,
    ackNote: null,
    snoozedUntil: null,
    snoozedByAdminId: null,
    snoozeReason: null,
  };
  return [
    {
      ...base,
      id: "alert_demo_account_cost",
      key: "account_cost_spike:usr_demo",
      kind: "accountCostSpike",
      severity: "warning",
      values: { userId: "usr_demo", plan: "STANDARD", usd: 16.4, limitUsd: 15 },
      firstSeenAt: iso(3 * HOUR),
      lastSeenAt: iso(10 * 60_000),
      lastSentAt: iso(3 * HOUR),
      occurrences: 3,
    },
    {
      ...base,
      id: "alert_demo_webhooks",
      key: "webhook_failures",
      kind: "webhookFailures",
      severity: "critical",
      values: { failed: 1, stuck: 0 },
      firstSeenAt: iso(2 * HOUR),
      lastSeenAt: iso(10 * 60_000),
      lastSentAt: iso(70 * 60_000),
      occurrences: 2,
    },
    {
      ...base,
      id: "alert_demo_job",
      key: "job_failed:send-emails",
      kind: "jobFailed",
      severity: "warning",
      values: { job: "send-emails", error: "partial_failure" },
      firstSeenAt: iso(30 * HOUR),
      lastSeenAt: iso(26 * HOUR),
      lastSentAt: iso(30 * HOUR),
      occurrences: 4,
      clearedAt: iso(25 * HOUR),
    },
  ];
}

let alerts = new Map<string, FakeAlert>();

export function resetFakeAlerts() {
  alerts = new Map(demoAlerts().map((a) => [a.id, a]));
}
resetFakeAlerts();

export function fakeAlertState(a: FakeAlert, now = new Date()): AlertState {
  if (a.snoozedUntil && new Date(a.snoozedUntil) > now) return "snoozed";
  if (a.clearedAt) return "cleared";
  return a.acknowledgedAt ? "acknowledged" : "open";
}

const view = (a: FakeAlert): KlecxAlert => ({ ...a, state: fakeAlertState(a) });

/** Tests: an alert in the fake (defaults: an open warning). */
export function addFakeAlert(a: Partial<FakeAlert> & { id: string }): FakeAlert {
  const now = new Date().toISOString();
  const full: FakeAlert = {
    key: a.id,
    kind: "limitAbuse",
    severity: "warning",
    values: {},
    firstSeenAt: now,
    lastSeenAt: now,
    lastSentAt: null,
    occurrences: 1,
    clearedAt: null,
    acknowledgedAt: null,
    acknowledgedByAdminId: null,
    ackNote: null,
    snoozedUntil: null,
    snoozedByAdminId: null,
    snoozeReason: null,
    ...a,
  };
  alerts.set(full.id, full);
  return full;
}

export function fakeAlert(id: string): KlecxAlert | undefined {
  const a = alerts.get(id);
  return a ? view(a) : undefined;
}

const fail = (status: number, code: string, message: string): Result => ({ status, error: { code, message } });

function text(v: unknown, min: number, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= min && t.length <= max ? t : null;
}

export function fakeAlertRoutes(): Record<string, (ctx: Ctx) => Result> {
  return {
    "GET /api/v1/admin/alerts": ({ query }) => {
      const state = (query.get("state") ?? "open") as AlertState;
      const all = [...alerts.values()].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt) || b.id.localeCompare(a.id));
      const counts = { open: 0, acknowledged: 0, snoozed: 0, cleared: 0 };
      for (const a of all) counts[fakeAlertState(a)] += 1;
      const matching = all.filter((a) => fakeAlertState(a) === state);
      const limit = Math.min(Number(query.get("limit") ?? 50) || 50, 200);
      const cursor = query.get("cursor");
      const start = cursor ? matching.findIndex((a) => a.id === cursor) + 1 : 0;
      if (cursor && start === 0) return fail(400, "invalid_cursor", "Unknown cursor");
      const page = matching.slice(start, start + limit);
      return {
        status: 200,
        data: {
          items: page.map(view),
          nextCursor: matching.length > start + limit ? page[page.length - 1]!.id : null,
          counts,
        },
      };
    },
    "POST /api/v1/admin/alerts/:id/acknowledge": ({ params, body, claims }) => {
      const a = alerts.get(params.id!);
      if (!a) return fail(404, "not_found", "Alert not found");
      const note = text((body as { note?: unknown } | undefined)?.note, 3, 500);
      if (!note) return fail(422, "validation_failed", "A note of 3 to 500 characters is required");
      if (a.clearedAt) return fail(409, "alert_cleared", "This alert has stopped firing");
      if (a.acknowledgedAt) return { status: 200, data: { alert: view(a), changed: false } };
      Object.assign(a, { acknowledgedAt: new Date().toISOString(), acknowledgedByAdminId: claims.sub, ackNote: note });
      return { status: 200, data: { alert: view(a), changed: true } };
    },
    "POST /api/v1/admin/alerts/:id/snooze": ({ params, body, claims }) => {
      const a = alerts.get(params.id!);
      if (!a) return fail(404, "not_found", "Alert not found");
      const b = (body ?? {}) as { hours?: unknown; reason?: unknown };
      const reason = text(b.reason, 3, 500);
      if (!reason || typeof b.hours !== "number" || !Number.isInteger(b.hours) || b.hours < 1 || b.hours > 72) {
        return fail(422, "validation_failed", "Snooze for 1 to 72 hours, with a reason");
      }
      Object.assign(a, {
        snoozedUntil: new Date(Date.now() + b.hours * HOUR).toISOString(),
        snoozedByAdminId: claims.sub,
        snoozeReason: reason,
      });
      return { status: 200, data: { alert: view(a) } };
    },
    "POST /api/v1/admin/alerts/run": () => {
      const now = new Date().toISOString();
      const firing = [...alerts.values()].filter((a) => !a.clearedAt);
      for (const a of firing) {
        a.lastSeenAt = now;
        a.occurrences += 1;
      }
      return {
        status: 200,
        data: {
          checkedAt: now,
          firing: firing.map((a) => ({ key: a.key, kind: a.kind, severity: a.severity, values: a.values })),
          emailed: [],
        },
      };
    },
    "POST /api/v1/admin/monitoring/test-error": () => fail(500, "internal_error", "Something went wrong"),
  };
}
