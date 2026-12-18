import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listJobRuns, listJobs } from "@/server/services/jobs";
import {
  JOB_DESCRIPTIONS,
  JOB_GROUP_LABELS,
  JOB_NAME,
  JOB_STATE_VIEW,
  RUN_STATUS_VIEW,
  formatCounts,
  formatDuration,
  jobsPath,
} from "@/lib/jobs/catalog";
import { DateTime, EmptyState, KeyValue, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { RunJobButton } from "@/components/jobs/run-job-button";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Job" };

/**
 * Operations → Jobs → one job (guide Step 6.4, `jobs.read`): its state, what
 * it does, Run now (`jobs.run`) and its run history (Klecx keeps 30 days),
 * newest first.
 */
export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ job: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  const { access } = await requirePermission("jobs.read");
  const { job: rawJob } = await params;
  const job = decodeURIComponent(rawJob);
  if (!JOB_NAME.test(job)) notFound();
  const { cursor } = await searchParams;
  const actor = await actorFor();
  const [list, runs] = await Promise.all([
    klecxResult(() => listJobs(actor)),
    klecxResult(() => listJobRuns(actor, job, { cursor })),
  ]);
  const info = list.data?.items.find((j) => j.job === job) ?? null;
  if (list.data && !info) notFound();
  const canRun = access.permissions.has("jobs.run");
  const state = info ? JOB_STATE_VIEW[info.state] : null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        breadcrumbs={[{ label: "Operations" }, { label: "Jobs", href: jobsPath() }, { label: job }]}
        title={job}
        description={JOB_DESCRIPTIONS[job] ?? "A Klecx background job."}
        badge={
          state ? (
            <StatusBadge tone={state.tone} dot>
              {state.label}
            </StatusBadge>
          ) : undefined
        }
        actions={
          <div className="flex items-start gap-2">
            <Link
              href={jobsPath(job)}
              prefetch={false}
              className="bg-card hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium"
            >
              Refresh
            </Link>
            {canRun && info ? (
              <RunJobButton job={job} erasesData={info.erasesData} running={info.state === "running"} size="default" />
            ) : null}
          </div>
        }
      />

      {list.error ? (
        <KlecxErrorBox error={list.error} />
      ) : info ? (
        <section aria-label="Job summary" className="bg-card rounded-lg border p-4">
          <KeyValue
            items={[
              { label: "Schedule", value: JOB_GROUP_LABELS[info.group] ?? info.group },
              { label: "Erases data", value: info.erasesData ? "Yes (Run now asks for step-up and the job's name)" : "No" },
              { label: "Last success", value: info.lastSuccessAt ? <DateTime value={info.lastSuccessAt} /> : "Never" },
              {
                label: "Overdue after",
                value: info.overdueAt ? <DateTime value={info.overdueAt} /> : "—",
              },
              { label: "Failed runs (24 h)", value: info.failedLast24h.toLocaleString("en-US") },
              {
                label: "Running",
                value: info.leaseUntil ? (
                  <>
                    Yes, lease until <DateTime value={info.leaseUntil} />
                  </>
                ) : (
                  "No"
                ),
              },
            ]}
          />
        </section>
      ) : null}

      <section aria-labelledby="runs-heading" className="flex flex-col gap-3">
        <div>
          <h2 id="runs-heading" className="text-base font-semibold">
            Run history
          </h2>
          <p className="text-muted-foreground text-xs">
            Newest first; Klecx keeps 30 days. Runs skipped because another run held the lease aren&apos;t recorded. An error
            code is all Klecx keeps of a failure: the details are in its logs, under the job&apos;s name and the run&apos;s time.
          </p>
        </div>
        {runs.error ? (
          <KlecxErrorBox error={runs.error} />
        ) : runs.data.items.length === 0 ? (
          <EmptyState title="No runs yet" description="This job hasn't run in the last 30 days on this environment." />
        ) : (
          <>
            <div className="bg-card overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[40rem] text-sm">
                <caption className="sr-only">Runs of {job}</caption>
                <thead className="bg-muted/50 text-muted-foreground text-xs">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-medium">Started</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">Status</th>
                    <th scope="col" className="px-3 py-2 text-end font-medium">Duration</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">What it did</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">Error code</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.data.items.map((r) => {
                    const s = RUN_STATUS_VIEW[r.status] ?? { label: r.status, tone: "neutral" as const };
                    return (
                      <tr key={r.id} className={cn("border-t", r.status === "FAILED" && "bg-danger/5")}>
                        <td className="px-3 py-2">
                          <DateTime value={r.startedAt} />
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                        </td>
                        <td className="px-3 py-2 text-end tabular-nums">{formatDuration(r.durationMs)}</td>
                        <td className="text-muted-foreground px-3 py-2 text-xs">{formatCounts(r.counts, r.more)}</td>
                        <td className="px-3 py-2">
                          {r.errorCode ? <code className="text-danger text-xs">{r.errorCode}</code> : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-2">
              {cursor ? (
                <Link href={jobsPath(job)} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  First page
                </Link>
              ) : null}
              {runs.data.nextCursor ? (
                <Link
                  href={`${jobsPath(job)}?${new URLSearchParams({ cursor: runs.data.nextCursor })}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Next page
                </Link>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
