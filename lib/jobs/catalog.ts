/**
 * Step 6.4 — what each Klecx background job does, in the console's words
 * (from Klecx's `docs/background-jobs.md`). A job Klecx adds before this list
 * knows it still shows, with its name only.
 */

export const JOB_DESCRIPTIONS: Record<string, string> = {
  "reap-generations":
    "AI calls still running after 10 minutes are marked failed and their reserved credits released.",
  "reap-ask-messages": "Ask answers and queued questions stuck for 10 minutes are marked failed.",
  "send-emails": "Retries notification emails that failed (5 min, 30 min, 2 h, 12 h; 5 attempts).",
  "record-ai-costs": "Writes missing per-call cost records for finished AI calls.",
  "orphan-attachments":
    "Deletes unfinished or unused uploads and data-export files past their download window.",
  "expire-ownership-transfers": "Expires pending ownership transfers past their date and tells the sender.",
  "run-alerts": "Runs the monitoring checks and emails new alerts.",
  "rollup-costs": "Recomputes yesterday's and today's cost, revenue and usage rollups.",
  "expire-invites-shares": "Expires pending invitations past their date.",
  "purge-deleted":
    "Erases workspaces, projects and responses deleted more than 30 days ago, with their files.",
  "delete-accounts": "Erases accounts whose 30-day restore period has ended.",
  "enforce-member-limits":
    "Suspends extra collaborators of owners whose 14-day over-limit grace has ended.",
  "refresh-credit-periods": "Grants or expires credits of paid allowances whose period changed.",
  "purge-support-screenshots": "Deletes support screenshots older than 90 days.",
  "purge-speech-cache": "Deletes read-aloud audio not played for 90 days.",
  "reconcile-billing": "Compares live subscriptions with Creem and records differences (Billing → Drift).",
  "prune-job-runs": "Deletes job history older than 30 days.",
};

export const JOB_GROUP_LABELS: Record<string, string> = {
  frequent: "Every 5 minutes",
  hourly: "Hourly",
  daily: "Daily",
};

export type JobState = "running" | "stuck" | "failed" | "overdue" | "never_run" | "ok";

export const JOB_STATE_VIEW: Record<
  JobState,
  { label: string; tone: "success" | "danger" | "warning" | "info" | "neutral" }
> = {
  running: { label: "Running", tone: "info" },
  stuck: { label: "Stuck", tone: "danger" },
  failed: { label: "Failed", tone: "danger" },
  overdue: { label: "Overdue", tone: "danger" },
  never_run: { label: "Never run", tone: "neutral" },
  ok: { label: "OK", tone: "success" },
};

export const RUN_STATUS_VIEW: Record<
  string,
  { label: string; tone: "success" | "danger" | "warning" | "info" | "neutral" }
> = {
  RUNNING: { label: "Running", tone: "info" },
  SUCCEEDED: { label: "Succeeded", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  SKIPPED: { label: "Skipped", tone: "neutral" },
};

/** States the table highlights (and the Overview card counts). */
export const PROBLEM_STATES: readonly JobState[] = ["stuck", "failed", "overdue"];

/** Klecx's job names are lowercase words joined by hyphens. */
export const JOB_NAME = /^[a-z][a-z0-9-]{0,63}$/;

export function jobsPath(job?: string): string {
  return job ? `/operations/jobs/${encodeURIComponent(job)}` : "/operations/jobs";
}

/** "1.2 s", "340 ms", "2 min 5 s". */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** A run's counters as "deleted 3 · failed 0 · more". */
export function formatCounts(counts: { name: string; value: number | boolean }[], more: boolean): string {
  const parts = counts.map((c) => `${c.name} ${typeof c.value === "boolean" ? (c.value ? "yes" : "no") : c.value.toLocaleString("en-US")}`);
  if (more) parts.push("more to do");
  return parts.length ? parts.join(" · ") : "—";
}
