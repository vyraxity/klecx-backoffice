import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor, KLECX_LONG_TIMEOUT_MS } from "@/server/klecx/client";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import { JOB_NAME, PROBLEM_STATES, formatCounts, formatDuration } from "@/lib/jobs/catalog";
import {
  klecxJobListSchema,
  klecxJobRunsSchema,
  klecxRunJobSchema,
  type KlecxJobList,
  type KlecxJobRuns,
} from "@/lib/schemas/klecx/jobs";

/**
 * Operations → Jobs (guide Step 6.4, `ADMIN_CONSOLE.md` §22). Klecx's
 * background jobs: the list with each job's last run, last success, lease and
 * state, a job's run history (`jobs.read`), and **Run now** (`jobs.run`, a
 * reason, an idempotency key; the Klecx client writes this app's audit row
 * `job.run` with Klecx's result). Klecx runs the job under its lease, exactly
 * as the scheduler would, and answers when it finished.
 *
 * Jobs that erase people's data (`erasesData`: `purge-deleted`,
 * `delete-accounts`) also need step-up and the job's name typed back, which
 * Klecx checks again (`confirm`).
 */

/** Klecx may run a job for up to 300 s; wait a little less than the function limit. */
export const RUN_NOW_TIMEOUT_MS = KLECX_LONG_TIMEOUT_MS - 20_000;

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused("invalid", `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`);
  return r;
}

function checkJob(job: string) {
  if (!JOB_NAME.test(job)) throw new Refused("not_found", "Unknown job.");
}

/** Operations → Jobs (`jobs.read`): every job, as Klecx reports it now. */
export async function listJobs(actor: Actor): Promise<KlecxJobList> {
  await authorize(actor, "jobs.read", { action: "job.listed" });
  const klecx = await klecxFor(actor);
  return klecx.get("/api/v1/admin/jobs", klecxJobListSchema);
}

/** A job's history (`jobs.read`), newest first, forward cursor. */
export async function listJobRuns(actor: Actor, job: string, query: { cursor?: string } = {}): Promise<KlecxJobRuns> {
  await authorize(actor, "jobs.read", { action: "job.runs_listed", targetType: "job", targetId: job });
  checkJob(job);
  const qs = new URLSearchParams();
  if (query.cursor && /^[A-Za-z0-9_-]{1,64}$/.test(query.cursor)) qs.set("cursor", query.cursor);
  const klecx = await klecxFor(actor);
  const suffix = qs.size ? `?${qs}` : "";
  return klecx.get(`/api/v1/admin/jobs/${encodeURIComponent(job)}/runs${suffix}`, klecxJobRunsSchema);
}

/** The Overview card (`jobs.read`): jobs that are stuck, failed or overdue. */
export async function jobProblems(actor: Actor) {
  const list = await listJobs(actor);
  const problems = list.items.filter((j) => PROBLEM_STATES.includes(j.state));
  return { problems, total: list.items.length, checkedAt: list.checkedAt };
}

export type RunJobRequest = {
  job: string;
  /** Whether the page showed it as erasing data (the service asks Klecx's list again only to be sure). */
  reason: string;
  /** The job's name typed back; required for jobs that erase data. */
  confirm?: string;
  idempotencyKey?: string;
};

/**
 * Run now (`jobs.run`). For a job that erases data: step-up first and the
 * job's name typed back. The answer says what the run did.
 */
export async function runJobNow(actor: Actor, req: RunJobRequest): Promise<{ message: string; status: string; runId: string | null }> {
  await authorize(actor, "jobs.run", { action: "job.run", targetType: "job", targetId: req.job });
  checkJob(req.job);
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);

  // Whether it erases data comes from Klecx, never from the browser.
  const list = await klecx.get("/api/v1/admin/jobs", klecxJobListSchema);
  const info = list.items.find((j) => j.job === req.job);
  if (!info) throw new Refused("not_found", "Unknown job.");
  if (info.erasesData) {
    await authorize(actor, "jobs.run", { action: "job.run", stepUp: true, targetType: "job", targetId: req.job });
    if ((req.confirm ?? "").trim() !== req.job) {
      throw new Refused("invalid", `Type the job's name (${req.job}) to confirm.`);
    }
  }

  const res = await klecx.request("POST", `/api/v1/admin/jobs/${encodeURIComponent(req.job)}/run`, klecxRunJobSchema, {
    body: info.erasesData ? { confirm: req.job } : {},
    timeoutMs: RUN_NOW_TIMEOUT_MS,
    write: {
      idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: {
        action: "job.run",
        targetType: "job",
        targetId: req.job,
        metadata: { job: req.job, erasesData: info.erasesData },
      },
    },
  });
  const r = res.data;
  const did = formatCounts(r.counts, r.more);
  const message =
    r.status === "SKIPPED"
      ? "Another run of this job is in progress, so nothing ran. Refresh in a minute to see its result."
      : r.status === "FAILED"
        ? `The run failed (${r.errorCode ?? "error"}) after ${formatDuration(r.durationMs)}. ${did === "—" ? "" : `It did: ${did}. `}Klecx's logs have the details (search for the job's name).`
        : `Done in ${formatDuration(r.durationMs)}: ${did}.${r.replayed ? " (This answers your earlier request; it didn't run again.)" : ""}`;
  return { message, status: r.status, runId: r.runId };
}
