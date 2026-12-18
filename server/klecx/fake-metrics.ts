import "server-only";
import { randomUUID } from "node:crypto";
import {
  isLimitKind,
  type KlecxLimitHits,
  type KlecxMetrics,
  type LimitKind,
} from "@/lib/schemas/klecx/metrics";
import { MAX_METRICS_DAYS } from "@/lib/metrics/ranges";

/**
 * Step 6.2 — fake Klecx handlers for `GET /api/v1/admin/metrics` and
 * `GET /api/v1/admin/limit-hits` (used by `server/klecx/fake.ts`).
 */

type Result =
  | { status: number; data: unknown }
  | {
      status: number;
      error: { code: string; message: string; details?: unknown };
    };

type Handler = (ctx: {
  query: URLSearchParams;
  claims: { perms: string[] };
}) => Result;

export type FakeLimitHitRow = {
  id: string;
  userId: string;
  kind: LimitKind;
  day: string; // YYYY-MM-DD
  count: number;
  firstAt: string;
  lastAt: string;
};

export type FakePersonLookup = (userId: string) => {
  name: string | null;
  email: string;
  plan: string;
} | null;

const DAY_MS = 86_400_000;

let limitHitsStore: FakeLimitHitRow[] = [];
let metricsOverride: KlecxMetrics | null = null;

function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return "•••";
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return `${email[0]}•••@${domain[0]}•••${dot > 0 ? domain.slice(dot) : ""}`;
}

function formatDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseBounds(
  query: URLSearchParams
):
  | { ok: true; from: Date; to: Date }
  | { ok: false; code: string; message: string } {
  const rawTo = query.get("to");
  const rawFrom = query.get("from");

  if (rawTo !== null && Number.isNaN(Date.parse(rawTo))) {
    return { ok: false, code: "invalid_input", message: "Invalid `to` date" };
  }
  if (rawFrom !== null && Number.isNaN(Date.parse(rawFrom))) {
    return { ok: false, code: "invalid_input", message: "Invalid `from` date" };
  }

  const to = rawTo ? new Date(rawTo) : new Date();
  const from = rawFrom
    ? new Date(rawFrom)
    : new Date(
        Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() - 7)
      );

  if (!(from < to)) {
    return {
      ok: false,
      code: "invalid_range",
      message: "`from` must be before `to`",
    };
  }
  if (to.getTime() - from.getTime() > MAX_METRICS_DAYS * DAY_MS) {
    return {
      ok: false,
      code: "range_too_long",
      message: `At most ${MAX_METRICS_DAYS} days`,
    };
  }
  return { ok: true, from, to };
}

function daysBetween(from: Date, to: Date): string[] {
  const out: string[] = [];
  for (
    let t = Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth(),
      from.getUTCDate()
    );
    t < to.getTime();
    t += DAY_MS
  ) {
    out.push(formatDay(new Date(t)));
  }
  return out;
}

function inHalfOpenRange(dayStr: string, from: Date, to: Date): boolean {
  const t = Date.parse(`${dayStr}T00:00:00.000Z`);
  return t >= from.getTime() && t < to.getTime();
}

export function resetFakeMetrics(
  demoUserId = "usr_demo",
  disputedUserId = "usr_demo_disputed"
) {
  metricsOverride = null;
  const today = new Date();
  const d0 = formatDay(
    new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate()
      )
    )
  );
  const d1 = formatDay(
    new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate() - 1
      )
    )
  );
  const d2 = formatDay(
    new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate() - 2
      )
    )
  );

  limitHitsStore = [
    {
      id: "lhit_demo_1",
      userId: demoUserId,
      kind: "SEARCH_CAP",
      day: d0,
      count: 5,
      firstAt: `${d0}T09:15:00.000Z`,
      lastAt: `${d0}T14:40:00.000Z`,
    },
    {
      id: "lhit_demo_2",
      userId: demoUserId,
      kind: "DAILY_CREDIT_CAP",
      day: d1,
      count: 3,
      firstAt: `${d1}T11:00:00.000Z`,
      lastAt: `${d1}T16:20:00.000Z`,
    },
    {
      id: "lhit_demo_3",
      userId: disputedUserId,
      kind: "CONCURRENCY",
      day: d2,
      count: 4,
      firstAt: `${d2}T08:05:00.000Z`,
      lastAt: `${d2}T08:12:00.000Z`,
    },
  ];
}

export function addFakeLimitHit(
  input: Partial<FakeLimitHitRow> & { userId: string; kind: LimitKind }
): FakeLimitHitRow {
  const day = input.day ?? formatDay(new Date());
  const row: FakeLimitHitRow = {
    id: input.id ?? `lhit_${randomUUID().slice(0, 12)}`,
    userId: input.userId,
    kind: input.kind,
    day,
    count: input.count ?? 1,
    firstAt: input.firstAt ?? `${day}T10:00:00.000Z`,
    lastAt: input.lastAt ?? `${day}T10:05:00.000Z`,
  };
  const existingIdx = limitHitsStore.findIndex(
    (r) => r.userId === row.userId && r.kind === row.kind && r.day === row.day
  );
  if (existingIdx >= 0) limitHitsStore[existingIdx] = row;
  else limitHitsStore.push(row);
  return row;
}

export function clearFakeLimitHits() {
  limitHitsStore = [];
}

export function setFakeMetricsOverride(override: KlecxMetrics | null) {
  metricsOverride = override;
}

function round(n: number, digits = 4): number {
  return Math.round(n * 10 ** digits) / 10 ** digits;
}

function buildFakeMetrics(from: Date, to: Date): KlecxMetrics {
  const days = daysBetween(from, to);
  const daily = days.map((d, idx) => {
    const wave = (idx % 7) + 1;
    const completed = 40 + wave * 6;
    const failed = idx % 3 === 0 ? 2 : idx % 5 === 0 ? 1 : 0;
    const cancelled = idx % 4 === 0 ? 1 : 0;
    const total = completed + failed + cancelled;
    const providerUsd = round(completed * 0.0185 + failed * 0.001, 4);
    const revenueUsd = idx % 3 === 0 ? round(14.99 * ((idx % 2) + 1), 2) : 0;
    return {
      day: d,
      total,
      completed,
      failed,
      cancelled,
      providerUsd,
      revenueUsd,
    };
  });

  const totalCalls = daily.reduce((s, d) => s + d.total, 0);
  const completedCalls = daily.reduce((s, d) => s + d.completed, 0);
  const failedCalls = daily.reduce((s, d) => s + d.failed, 0);
  const totalCost = round(
    daily.reduce((s, d) => s + d.providerUsd, 0),
    4
  );
  const totalRevenue = round(
    daily.reduce((s, d) => s + d.revenueUsd, 0),
    2
  );

  const quotaFailures = Math.ceil(failedCalls * 0.6);
  const timeoutFailures = failedCalls - quotaFailures;
  const failuresByCategory: Record<string, number> = {};
  if (quotaFailures > 0) failuresByCategory.provider_quota = quotaFailures;
  if (timeoutFailures > 0)
    failuresByCategory.provider_timeout = timeoutFailures;

  const searchesByDay: Record<string, number> = {};
  let searchesExecuted = 0;
  days.forEach((d, idx) => {
    const count = 6 + (idx % 5) * 2;
    searchesByDay[d] = count;
    searchesExecuted += count;
  });
  const searchQueries = Math.round(searchesExecuted * 1.4);
  const searchProviderUsd = round(searchQueries * 0.014, 4);
  const searchSurchargeUsd = round(searchesExecuted * 0.01, 4);
  const monthEnd = new Date(to.getTime() - 1);
  const mtdMonth = monthEnd.toISOString().slice(0, 7);
  const mtdRequests = Math.min(4_800, Math.max(searchesExecuted, 320));

  // Aggregate limitHits from the fake store for `[from, to)`.
  const matchingHits = limitHitsStore.filter((r) =>
    inHalfOpenRange(r.day, from, to)
  );
  const limitHits: Record<string, { people: number; hits: number }> = {};
  const peopleByKind = new Map<string, Set<string>>();
  for (const h of matchingHits) {
    const bucket = (limitHits[h.kind] ??= { people: 0, hits: 0 });
    bucket.hits += h.count;
    const set = peopleByKind.get(h.kind) ?? new Set<string>();
    set.add(h.userId);
    peopleByKind.set(h.kind, set);
  }
  for (const [k, set] of peopleByKind) {
    limitHits[k]!.people = set.size;
  }

  const textCalls = Math.round(totalCalls * 0.48);
  const askCalls = Math.round(totalCalls * 0.2);
  const batchCalls = Math.round(totalCalls * 0.08);
  const reviewCalls = Math.round(totalCalls * 0.07);
  const speechCalls = Math.round(totalCalls * 0.09);
  const transcribeCalls = Math.round(totalCalls * 0.05);
  const titleCalls = Math.max(
    0,
    totalCalls -
      textCalls -
      askCalls -
      batchCalls -
      reviewCalls -
      speechCalls -
      transcribeCalls
  );

  const payments = Math.max(1, Math.round(totalRevenue / 14.99));

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    generations: {
      total: totalCalls,
      completed: completedCalls,
      failed: failedCalls,
      successRate: totalCalls > 0 ? round(completedCalls / totalCalls, 4) : null,
      failuresByCategory,
      byKind: {
        TEXT: {
          total: textCalls,
          completed: Math.max(0, textCalls - quotaFailures),
          failed: quotaFailures,
          providerUsd: round(totalCost * 0.52, 4),
        },
        ANNOTATION_REPLY: {
          total: askCalls,
          completed: Math.max(0, askCalls - timeoutFailures),
          failed: timeoutFailures,
          providerUsd: round(totalCost * 0.21, 4),
        },
        QUESTION_BATCH: {
          total: batchCalls,
          completed: batchCalls,
          failed: 0,
          providerUsd: round(totalCost * 0.09, 4),
        },
        DOCUMENT_REVIEW: {
          total: reviewCalls,
          completed: reviewCalls,
          failed: 0,
          providerUsd: round(totalCost * 0.08, 4),
        },
        SPEECH: {
          total: speechCalls,
          completed: speechCalls,
          failed: 0,
          providerUsd: round(totalCost * 0.06, 4),
        },
        TRANSCRIPTION: {
          total: transcribeCalls,
          completed: transcribeCalls,
          failed: 0,
          providerUsd: round(totalCost * 0.03, 4),
        },
        TITLE: {
          total: titleCalls,
          completed: titleCalls,
          failed: 0,
          providerUsd: round(totalCost * 0.01, 4),
        },
      },
    },
    latencyMs: {
      "text-standard": {
        count: Math.max(1, Math.round(completedCalls * 0.45)),
        firstTokenP50: 640,
        firstTokenP95: 1_480,
        totalP50: 3_420,
        totalP95: 7_850,
      },
      "text-economy": {
        count: Math.max(1, Math.round(completedCalls * 0.41)),
        firstTokenP50: 310,
        firstTokenP95: 790,
        totalP50: 1_540,
        totalP95: 3_610,
      },
      "speech-natural": {
        count: Math.max(1, speechCalls),
        firstTokenP50: null,
        firstTokenP95: null,
        totalP50: 1_120,
        totalP95: 2_430,
      },
      "audio-transcribe": {
        count: Math.max(1, transcribeCalls),
        firstTokenP50: null,
        firstTokenP95: null,
        totalP50: 890,
        totalP95: 1_960,
      },
    },
    daily,
    cost: {
      providerUsd: totalCost,
      revenueUsd: totalRevenue,
      costToRevenue:
        totalRevenue > 0 ? round(totalCost / totalRevenue, 4) : null,
    },
    plans: {
      FREE: {
        providerUsd: round(totalCost * 0.14, 4),
        revenueUsd: 0,
        creditsBurned: 2_400,
        creditsBurnedUsd: 4.8,
      },
      LITE: {
        providerUsd: round(totalCost * 0.2, 4),
        revenueUsd: round(totalRevenue * 0.18, 2),
        creditsBurned: 4_100,
        creditsBurnedUsd: 8.2,
      },
      STANDARD: {
        providerUsd: round(totalCost * 0.34, 4),
        revenueUsd: round(totalRevenue * 0.42, 2),
        creditsBurned: 7_650,
        creditsBurnedUsd: 15.3,
      },
      PRO: {
        providerUsd: round(totalCost * 0.32, 4),
        revenueUsd: round(totalRevenue * 0.4, 2),
        creditsBurned: 8_900,
        creditsBurnedUsd: 17.8,
      },
    },
    searches: {
      executed: searchesExecuted,
      queries: searchQueries,
      byDay: searchesByDay,
      surchargeUsd: searchSurchargeUsd,
      providerUsd: searchProviderUsd,
      monthToDate: {
        month: mtdMonth,
        requests: mtdRequests,
        queries: Math.round(mtdRequests * 1.4),
        freeRequests: 5_000,
        freeRemaining: Math.max(0, 5_000 - mtdRequests),
      },
    },
    voice: {
      transcriptionSeconds: transcribeCalls * 42,
      transcriptionUsd: round(totalCost * 0.03, 4),
      readAloudSeconds: speechCalls * 65,
      readAloudUsd: round(totalCost * 0.06, 4),
    },
    reviews: {
      count: reviewCalls,
      providerUsd: round(totalCost * 0.08, 4),
      avgUsd:
        reviewCalls > 0 ? round((totalCost * 0.08) / reviewCalls, 4) : null,
    },
    asks: {
      generations: askCalls + batchCalls,
      workspaces: Math.max(1, Math.round((askCalls + batchCalls) / 4)),
      perWorkspaceP50: 3,
      perWorkspaceMax: 14,
      depthDistribution: {
        "1": Math.round((askCalls + batchCalls) * 0.62),
        "2": Math.round((askCalls + batchCalls) * 0.25),
        "3": Math.max(
          1,
          askCalls +
            batchCalls -
            Math.round((askCalls + batchCalls) * 0.62) -
            Math.round((askCalls + batchCalls) * 0.25)
        ),
      },
    },
    notes: {
      created: Math.max(4, days.length * 2),
      workspaces: Math.max(2, Math.round(days.length * 0.8)),
    },
    billing: {
      payments,
      payers: Math.max(1, Math.round(payments * 0.85)),
      revenueUsd: totalRevenue,
      refunds: {
        count: 1,
        amountUsd: 4.99,
        firstPurchase: 1,
        renewal: 0,
        rate: round(1 / payments, 4),
      },
      disputes: {
        count: 1,
        rate: round(1 / payments, 4),
      },
      webhooks: {
        failed: 1,
        unprocessed: 0,
      },
    },
    funnel: {
      signups: Math.max(12, days.length * 3),
      verified: Math.max(9, Math.round(days.length * 2.4)),
      firstGeneration: Math.max(7, Math.round(days.length * 1.9)),
      paid: Math.max(2, Math.round(days.length * 0.45)),
    },
    limitHits,
  };
}

export function fakeMetricsRoutes(deps: {
  person: FakePersonLookup;
}): Record<string, Handler> {
  return {
    "GET /api/v1/admin/metrics": ({ query }) => {
      const bounds = parseBounds(query);
      if (!bounds.ok) {
        return {
          status: 400,
          error: { code: bounds.code, message: bounds.message },
        };
      }
      if (metricsOverride) return { status: 200, data: metricsOverride };
      return {
        status: 200,
        data: buildFakeMetrics(bounds.from, bounds.to),
      };
    },

    "GET /api/v1/admin/limit-hits": ({ query, claims }) => {
      const bounds = parseBounds(query);
      if (!bounds.ok) {
        return {
          status: 400,
          error: { code: bounds.code, message: bounds.message },
        };
      }

      const rawKind = query.get("kind") ?? undefined;
      if (rawKind !== undefined && !isLimitKind(rawKind)) {
        return {
          status: 400,
          error: { code: "invalid_input", message: "Invalid limit kind" },
        };
      }

      const userIdFilter = query.get("userId")?.trim() || undefined;
      const cursor = query.get("cursor")?.trim() || undefined;
      const rawLimit = query.get("limit");
      const take = rawLimit
        ? Math.min(Math.max(Number.parseInt(rawLimit, 10) || 50, 1), 100)
        : 50;
      const pii = claims.perms.includes("users.pii");

      const matching = limitHitsStore
        .filter(
          (r) =>
            inHalfOpenRange(r.day, bounds.from, bounds.to) &&
            (!userIdFilter || r.userId === userIdFilter) &&
            (!rawKind || r.kind === rawKind)
        )
        .sort(
          (a, b) =>
            b.day.localeCompare(a.day) ||
            b.lastAt.localeCompare(a.lastAt) ||
            b.id.localeCompare(a.id)
        );

      let startIdx = 0;
      if (cursor) {
        const idx = matching.findIndex((r) => r.id === cursor);
        if (idx < 0) {
          return {
            status: 400,
            error: { code: "invalid_cursor", message: "Unknown cursor" },
          };
        }
        startIdx = idx + 1;
      }

      const slice = matching.slice(startIdx, startIdx + take + 1);
      const page = slice.slice(0, take);

      const byUser = new Map<
        string,
        {
          totalHits: number;
          days: Set<string>;
          kinds: Set<string>;
          lastAt: string;
        }
      >();
      let totalHits = 0;
      for (const r of matching) {
        totalHits += r.count;
        const agg = byUser.get(r.userId) ?? {
          totalHits: 0,
          days: new Set<string>(),
          kinds: new Set<string>(),
          lastAt: r.lastAt,
        };
        agg.totalHits += r.count;
        agg.days.add(r.day);
        agg.kinds.add(r.kind);
        if (r.lastAt > agg.lastAt) agg.lastAt = r.lastAt;
        byUser.set(r.userId, agg);
      }

      const sortedTop = [...byUser.entries()]
        .sort(
          (a, b) =>
            b[1].totalHits - a[1].totalHits ||
            b[1].lastAt.localeCompare(a[1].lastAt) ||
            a[0].localeCompare(b[0])
        )
        .slice(0, 20);

      const personInfo = (uid: string) => {
        const p = deps.person(uid);
        if (!p) {
          return {
            userName: null,
            userEmail: null,
            userEmailMasked: false,
            plan: "FREE",
          };
        }
        return {
          userName: pii ? p.name : null,
          userEmail: pii ? p.email : maskEmail(p.email),
          userEmailMasked: !pii,
          plan: p.plan,
        };
      };

      const payload: KlecxLimitHits = {
        range: {
          from: bounds.from.toISOString(),
          to: bounds.to.toISOString(),
        },
        items: page.map((r) => ({
          id: r.id,
          userId: r.userId,
          ...personInfo(r.userId),
          kind: r.kind,
          day: r.day,
          count: r.count,
          firstAt: r.firstAt,
          lastAt: r.lastAt,
        })),
        topAccounts: sortedTop.map(([uid, agg]) => ({
          userId: uid,
          ...personInfo(uid),
          totalHits: agg.totalHits,
          daysHit: agg.days.size,
          kinds: [...agg.kinds].sort(),
          lastAt: agg.lastAt,
        })),
        totals: {
          hits: totalHits,
          people: byUser.size,
          rows: matching.length,
        },
        nextCursor: slice.length > take ? page[page.length - 1]!.id : null,
        hasPii: pii,
      };

      return { status: 200, data: payload };
    },
  };
}
