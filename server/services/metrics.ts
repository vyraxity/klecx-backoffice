import "server-only";
import type { Actor } from "@/server/authz/permissions";
import {
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import {
  klecxLimitHitsSchema,
  klecxMetricsSchema,
  type KlecxLimitHits,
  type KlecxMetrics,
  type LimitKind,
} from "@/lib/schemas/klecx/metrics";
import { lastNDaysUtcRange } from "@/lib/costs/ranges";
import { toKlecxMetricsBounds } from "@/lib/metrics/ranges";

/**
 * Step 6.2 — Operations → Metrics service (`metrics.read`).
 *
 * Calls Klecx's `GET /api/v1/admin/metrics` and `GET /api/v1/admin/limit-hits`
 * via `klecxFor(actor)` (signed per-request Ed25519 token, permission checked
 * and refused reads audited before sending, response validated with zod).
 * `KlecxError` is converted to `KlecxErrorView` so pages render `<ErrorState>`
 * with the traceable request id; `Refused` always propagates.
 */

export type MetricsServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: KlecxErrorView };

async function runKlecxLoad<T>(
  fn: () => Promise<T>
): Promise<MetricsServiceResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof KlecxError) {
      return { ok: false, error: err.toView() };
    }
    throw err;
  }
}

export async function getMetrics(
  actor: Actor,
  range: { from: string; to: string }
): Promise<KlecxMetrics> {
  const bounds = toKlecxMetricsBounds(range);
  const qs = new URLSearchParams({ from: bounds.from, to: bounds.to });
  const klecx = await klecxFor(actor);
  return klecx.get(`/api/v1/admin/metrics?${qs.toString()}`, klecxMetricsSchema);
}

export async function listLimitHits(
  actor: Actor,
  query: {
    from: string;
    to: string;
    userId?: string;
    kind?: LimitKind;
    cursor?: string;
    limit?: number;
  }
): Promise<KlecxLimitHits> {
  const bounds = toKlecxMetricsBounds({ from: query.from, to: query.to });
  const qs = new URLSearchParams({ from: bounds.from, to: bounds.to });
  if (query.userId) qs.set("userId", query.userId);
  if (query.kind) qs.set("kind", query.kind);
  if (query.cursor) qs.set("cursor", query.cursor);
  if (query.limit !== undefined) qs.set("limit", String(query.limit));
  const klecx = await klecxFor(actor);
  return klecx.get(
    `/api/v1/admin/limit-hits?${qs.toString()}`,
    klecxLimitHitsSchema
  );
}

export async function loadMetricsDashboard(
  actor: Actor,
  input: {
    range: { from: string; to: string };
    limitKind?: LimitKind;
    limitUserId?: string;
    limitCursor?: string;
  }
): Promise<
  MetricsServiceResult<{
    metrics: KlecxMetrics;
    limitHits: KlecxLimitHits;
  }>
> {
  return runKlecxLoad(async () => {
    const [metrics, limitHits] = await Promise.all([
      getMetrics(actor, input.range),
      listLimitHits(actor, {
        from: input.range.from,
        to: input.range.to,
        kind: input.limitKind,
        userId: input.limitUserId,
        cursor: input.limitCursor,
      }),
    ]);
    return { metrics, limitHits };
  });
}

/** Last 7 UTC days of metrics for the Overview card (`metrics.read`). */
export async function loadOverviewMetrics(
  actor: Actor,
  now = new Date()
): Promise<MetricsServiceResult<KlecxMetrics>> {
  const range = lastNDaysUtcRange(7, now);
  return runKlecxLoad(() => getMetrics(actor, range));
}

/** Last 30 UTC days of plan-limit hits for one person (Person Overview panel). */
export async function loadPersonLimitHits(
  actor: Actor,
  userId: string,
  now = new Date()
): Promise<MetricsServiceResult<KlecxLimitHits>> {
  const range = lastNDaysUtcRange(30, now);
  return runKlecxLoad(() =>
    listLimitHits(actor, {
      from: range.from,
      to: range.to,
      userId,
      limit: 10,
    })
  );
}
