import "server-only";
import type { KlecxJobRun } from "@/lib/schemas/klecx/jobs";

/**
 * Step 6.4 — fake Klecx handlers for `/api/v1/admin/jobs*` (used by
 * `server/klecx/fake.ts`). Klecx's job list and schedule groups, a seeded
 * history (one failed job, one overdue job), and "Run now" that appends a
 * run (SKIPPED while a test holds the job's lease). Erasing jobs need
 * `confirm` = the job's name, a write needs the token's reason, and a retried
 * idempotency key answers the first run, as in Klecx.
 */

type Result =
  | { status: number; data: unknown }
  | { status: number; error: { code: string; message: string; details?: unknown } };

type Ctx = {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  claims: { reason?: string };
  idempotencyKey: string | null;
};

/** Klecx's `lib/jobs/schedules.ts` (Step 10.3). */
export const FAKE_JOB_SCHEDULES: Record<string, "frequent" | "hourly" | "daily"> = {
  "reap-generations": "frequent",
  "reap-ask-messages": "frequent",
  "send-emails": "frequent",
  "record-ai-costs": "frequent",
  "orphan-attachments": "hourly",
  "expire-ownership-transfers": "hourly",
  "run-alerts": "hourly",
  "rollup-costs": "hourly",
  "expire-invites-shares": "daily",
  "purge-deleted": "daily",
  "delete-accounts": "daily",
  "enforce-member-limits": "daily",
  "refresh-credit-periods": "daily",
  "purge-support-screenshots": "daily",
  "purge-speech-cache": "daily",
  "reconcile-billing": "daily",
  "prune-job-runs": "daily",
};
const GROUP_MINUTES = { frequent: 5, hourly: 60, daily: 1440 } as const;
const ERASING = new Set(["purge-deleted", "delete-accounts"]);
const STUCK_MINUTES = 15;
const OVERDUE_INTERVALS = 3;
const MIN = 60_000;

type State = {
  runs: Map<string, KlecxJobRun[]>;
  leases: Map<string, Date>;
  replies: Map<string, unknown>;
  seq: number;
};

let state: State = fresh();

function run(id: string, status: KlecxJobRun["status"], startedAt: Date, ms: number | null, counts: KlecxJobRun["counts"], errorCode: string | null = null): KlecxJobRun {
  return {
    id,
    status,
    startedAt: startedAt.toISOString(),
    finishedAt: ms === null ? null : new Date(startedAt.getTime() + ms).toISOString(),
    durationMs: ms,
    counts,
    more: false,
    errorCode,
  };
}

function fresh(): State {
  const now = Date.now();
  const runs = new Map<string, KlecxJobRun[]>();
  let n = 0;
  for (const [job, group] of Object.entries(FAKE_JOB_SCHEDULES)) {
    const every = GROUP_MINUTES[group] * MIN;
    const list: KlecxJobRun[] = [];
    // A history of successful runs, newest first.
    for (let i = 0; i < 3; i++) {
      list.push(run(`jr_demo_${++n}`, "SUCCEEDED", new Date(now - (i + 0.5) * every), 800 + i * 50, [{ name: "deleted", value: i }]));
    }
    runs.set(job, list);
  }
  // A failed run on top of `purge-speech-cache`.
  runs.get("purge-speech-cache")!.unshift(
    run("jr_demo_failed", "FAILED", new Date(now - 2 * 60 * MIN), 1200, [{ name: "deleted", value: 4 }, { name: "fileErrors", value: 1 }], "partial_failure")
  );
  // `refresh-credit-periods` last succeeded 4 days ago (overdue).
  runs.set(
    "refresh-credit-periods",
    [run("jr_demo_old", "SUCCEEDED", new Date(now - 4 * 1440 * MIN), 2100, [{ name: "checked", value: 12 }])]
  );
  // `send-emails` has never run on this environment.
  runs.set("send-emails", []);
  return { runs, leases: new Map(), replies: new Map(), seq: 0 };
}

export function resetFakeJobs() {
  state = fresh();
}

/** Tests: the job's lease is held (Run now answers SKIPPED) until `until`, or released with null. */
export function setFakeJobLease(job: string, until: Date | null) {
  if (until) state.leases.set(job, until);
  else state.leases.delete(job);
}

/** Tests: the job's runs, newest first. */
export function fakeJobRuns(job: string): KlecxJobRun[] {
  return state.runs.get(job) ?? [];
}

/** Tests: replace a job's history (newest first). */
export function setFakeJobRuns(job: string, runs: KlecxJobRun[]) {
  state.runs.set(job, runs);
}

function jobView(job: string, now: Date) {
  const group = FAKE_JOB_SCHEDULES[job]!;
  const runs = state.runs.get(job) ?? [];
  const last = runs[0] ?? null;
  const lastOk = runs.find((r) => r.status === "SUCCEEDED") ?? null;
  const lease = state.leases.get(job);
  const leaseUntil = lease && lease > now ? lease : null;
  const overdueAt = lastOk ? new Date(new Date(lastOk.startedAt).getTime() + (GROUP_MINUTES[group] * OVERDUE_INTERVALS + 30) * MIN) : null;
  const dayAgo = now.getTime() - 1440 * MIN;
  const stuck = runs.some((r) => r.status === "RUNNING" && new Date(r.startedAt).getTime() < now.getTime() - STUCK_MINUTES * MIN && new Date(r.startedAt).getTime() >= dayAgo);
  const state_ = leaseUntil
    ? "running"
    : stuck
      ? "stuck"
      : last?.status === "FAILED"
        ? "failed"
        : overdueAt && now > overdueAt
          ? "overdue"
          : !last
            ? "never_run"
            : "ok";
  return {
    job,
    group,
    intervalMinutes: GROUP_MINUTES[group],
    erasesData: ERASING.has(job),
    state: state_,
    lastRun: last,
    lastSuccessAt: lastOk?.startedAt ?? null,
    failedLast24h: runs.filter((r) => r.status === "FAILED" && new Date(r.startedAt).getTime() >= dayAgo).length,
    leaseUntil: leaseUntil?.toISOString() ?? null,
    overdueAt: overdueAt?.toISOString() ?? null,
  };
}

const notFound = (): Result => ({ status: 404, error: { code: "not_found", message: "Job not found" } });

export function fakeJobRoutes(): Record<string, (ctx: Ctx) => Result> {
  return {
    "GET /api/v1/admin/jobs": () => {
      const now = new Date();
      return {
        status: 200,
        data: {
          items: Object.keys(FAKE_JOB_SCHEDULES).map((j) => jobView(j, now)),
          thresholds: { stuckMinutes: STUCK_MINUTES, overdueIntervals: OVERDUE_INTERVALS },
          checkedAt: now.toISOString(),
        },
      };
    },
    "GET /api/v1/admin/jobs/:job/runs": ({ params, query }) => {
      const job = params.job ?? "";
      if (!(job in FAKE_JOB_SCHEDULES)) return notFound();
      const all = state.runs.get(job) ?? [];
      const limit = Math.min(Math.max(Number(query.get("limit") ?? 30) || 30, 1), 100);
      const cursor = query.get("cursor");
      let start = 0;
      if (cursor) {
        const i = all.findIndex((r) => r.id === cursor);
        if (i < 0) return { status: 400, error: { code: "invalid_cursor", message: "Unknown cursor" } };
        start = i + 1;
      }
      const page = all.slice(start, start + limit);
      return {
        status: 200,
        data: { job, items: page, nextCursor: start + limit < all.length ? page[page.length - 1]!.id : null },
      };
    },
    "POST /api/v1/admin/jobs/:job/run": ({ params, body, claims, idempotencyKey }) => {
      const job = params.job ?? "";
      if (!(job in FAKE_JOB_SCHEDULES)) return notFound();
      if (!claims.reason?.trim()) return { status: 400, error: { code: "reason_required", message: "A reason is required" } };
      const confirm = (body as { confirm?: unknown } | null)?.confirm;
      if (ERASING.has(job) && confirm !== job) {
        return { status: 400, error: { code: "confirmation_required", message: "This job erases data: confirm with its name" } };
      }
      const replayKey = idempotencyKey ? `${job}:${idempotencyKey}` : null;
      const earlier = replayKey ? state.replies.get(replayKey) : undefined;
      if (earlier) return { status: 200, data: { ...(earlier as object), replayed: true } };
      const now = new Date();
      const lease = state.leases.get(job);
      let data;
      if (lease && lease > now) {
        data = { job, status: "SKIPPED", runId: null, counts: [], more: false, errorCode: null, durationMs: 3, replayed: false };
      } else {
        const r = run(`jr_fake_${++state.seq}`, "SUCCEEDED", now, 640, [{ name: "deleted", value: 0 }]);
        state.runs.set(job, [r, ...(state.runs.get(job) ?? [])]);
        data = { job, status: "SUCCEEDED", runId: r.id, counts: r.counts, more: false, errorCode: null, durationMs: 640, replayed: false };
      }
      if (replayKey) state.replies.set(replayKey, data);
      return { status: 200, data };
    },
  };
}
