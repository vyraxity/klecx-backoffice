import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listJobs } from "@/server/services/jobs";
import {
  JOB_DESCRIPTIONS,
  JOB_GROUP_LABELS,
  JOB_STATE_VIEW,
  PROBLEM_STATES,
  RUN_STATUS_VIEW,
  formatCounts,
  formatDuration,
  jobsPath,
} from "@/lib/jobs/catalog";
import type { KlecxJob } from "@/lib/schemas/klecx/jobs";
import { DateTime, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { RunJobButton } from "@/components/jobs/run-job-button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Jobs" };

/**
 * Operations → **Jobs** (guide Step 6.4, `ADMIN_CONSOLE.md` §22,
 * `jobs.read`): Klecx's background jobs with their last run, last success and
 * state; stuck, failed and overdue jobs first and highlighted. **Run now**
 * with `jobs.run` (step-up and the typed job name for jobs that erase data).
 */
export default async function JobsPage() {
  const { access } = await requirePermission("jobs.read");
  const actor = await actorFor();
  const res = await klecxResult(() => listJobs(actor));
  const canRun = access.permissions.has("jobs.run");

  // Problems first, then Klecx's order (its schedule groups).
  const items = res.data
    ? [...res.data.items].sort(
        (a, b) => Number(PROBLEM_STATES.includes(b.state)) - Number(PROBLEM_STATES.includes(a.state))
      )
    : [];
  const problems = items.filter((j) => PROBLEM_STATES.includes(j.state)).length;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Jobs" }]}
        title="Jobs"
        description="Klecx's background jobs (clean-up, email retries, credit periods, erasing deleted accounts, billing checks). Each runs on a schedule; Run now runs one at once, under the same rules."
        actions={
          <Link
            href={jobsPath()}
            prefetch={false}
            className="bg-card hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium"
          >
            Refresh
          </Link>
        }
      />
      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            {problems === 0
              ? "Every job is running on schedule."
              : `${problems} job${problems === 1 ? " needs" : "s need"} attention.`}{" "}
            Stuck = a run unfinished after {res.data.thresholds.stuckMinutes} minutes; overdue = no success for{" "}
            {res.data.thresholds.overdueIntervals} intervals (+30 min). Checked <DateTime value={res.data.checkedAt} />.
          </p>
          <div className="bg-card overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[56rem] text-sm">
              <caption className="sr-only">Background jobs</caption>
              <thead className="bg-muted/50 text-muted-foreground text-start text-xs">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Job</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Schedule</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">State</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Last run</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Last success</th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">Failed (24 h)</th>
                  {canRun ? (
                    <th scope="col" className="px-3 py-2 text-end font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {items.map((j) => (
                  <JobRow key={j.job} job={j} canRun={canRun} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function JobRow({ job: j, canRun }: { job: KlecxJob; canRun: boolean }) {
  const state = JOB_STATE_VIEW[j.state];
  const problem = PROBLEM_STATES.includes(j.state);
  const last = j.lastRun;
  const lastStatus = last ? (RUN_STATUS_VIEW[last.status] ?? { label: last.status, tone: "neutral" as const }) : null;
  return (
    <tr className={cn("border-t align-top", problem && "bg-danger/5")}>
      <th scope="row" className="px-3 py-2 text-start font-normal">
        <Link href={jobsPath(j.job)} className="font-mono text-sm underline underline-offset-2">
          {j.job}
        </Link>
        {j.erasesData ? (
          <StatusBadge tone="warning" className="ms-2">
            Erases data
          </StatusBadge>
        ) : null}
        <p className="text-muted-foreground mt-0.5 max-w-80 text-xs">{JOB_DESCRIPTIONS[j.job] ?? ""}</p>
      </th>
      <td className="px-3 py-2">{JOB_GROUP_LABELS[j.group] ?? j.group}</td>
      <td className="px-3 py-2">
        <StatusBadge tone={state.tone} dot>
          {state.label}
        </StatusBadge>
        {j.state === "overdue" && j.overdueAt ? (
          <p className="text-muted-foreground mt-1 text-xs">
            Since <DateTime value={j.overdueAt} />
          </p>
        ) : null}
      </td>
      <td className="px-3 py-2">
        {last && lastStatus ? (
          <div className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={lastStatus.tone}>{lastStatus.label}</StatusBadge>
              <DateTime value={last.startedAt} className="text-xs" />
            </span>
            <span className="text-muted-foreground text-xs">
              {formatDuration(last.durationMs)} · {formatCounts(last.counts, last.more)}
              {last.errorCode ? (
                <>
                  {" · "}
                  <code className="text-danger">{last.errorCode}</code>
                </>
              ) : null}
            </span>
          </div>
        ) : (
          <span className="text-muted-foreground">Never</span>
        )}
      </td>
      <td className="px-3 py-2">
        {j.lastSuccessAt ? <DateTime value={j.lastSuccessAt} /> : <span className="text-muted-foreground">—</span>}
      </td>
      <td className={cn("px-3 py-2 text-end tabular-nums", j.failedLast24h > 0 && "text-danger font-medium")}>
        {j.failedLast24h.toLocaleString("en-US")}
      </td>
      {canRun ? (
        <td className="px-3 py-2 text-end">
          <RunJobButton job={j.job} erasesData={j.erasesData} running={j.state === "running"} />
        </td>
      ) : null}
    </tr>
  );
}
