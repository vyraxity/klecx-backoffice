import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Actor } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { jobProblems } from "@/server/services/jobs";
import { JOB_STATE_VIEW, jobsPath } from "@/lib/jobs/catalog";
import { StatusBadge } from "@/components/shared";

/**
 * Overview card (guide Step 6.4, `jobs.read`): Klecx background jobs that are
 * failed, stuck or overdue, each linking to its page; else "all on schedule".
 */
export async function FailedJobsCard({ actor }: { actor: Actor }) {
  const res = await klecxResult(() => jobProblems(actor));
  const problems = res.data?.problems ?? [];
  return (
    <section
      aria-labelledby="failed-jobs-heading"
      className="bg-card flex flex-wrap items-start justify-between gap-3 rounded-lg border p-4"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id="failed-jobs-heading" className="text-sm font-semibold">
          Background jobs needing attention
        </h2>
        {res.error ? (
          <p className="text-muted-foreground text-sm">Couldn&apos;t reach Klecx ({res.error.message}).</p>
        ) : problems.length === 0 ? (
          <p className="flex items-center gap-2 text-sm">
            <StatusBadge tone="success" dot>
              None
            </StatusBadge>
            <span className="text-muted-foreground">All {res.data.total} jobs are running on schedule.</span>
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2 text-sm">
            {problems.map((j) => (
              <li key={j.job}>
                <Link href={jobsPath(j.job)} className="inline-flex items-center gap-1.5 hover:underline">
                  <StatusBadge tone={JOB_STATE_VIEW[j.state].tone} dot>
                    {JOB_STATE_VIEW[j.state].label}
                  </StatusBadge>
                  <span className="font-mono text-xs">{j.job}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Link
        href={jobsPath()}
        className="hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
      >
        Open Jobs
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Link>
    </section>
  );
}
