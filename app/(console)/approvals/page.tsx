import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import {
  APPROVAL_KIND_LABELS,
  listApprovals,
} from "@/server/services/approvals";
import {
  DateTime,
  EmptyState,
  PageHeader,
  StatusBadge,
} from "@/components/shared";
import { DecideApproval } from "@/components/admin/decide-approval";
import { RunAdjustmentButton } from "@/components/people/run-adjustment-button";
import { personPath } from "@/lib/routes/people";

export const metadata: Metadata = { title: "Approvals" };

const VIEWS = [
  { key: "pending", label: "Waiting for me" },
  { key: "mine", label: "My requests" },
  { key: "history", label: "History" },
] as const;

const STATUS_TONE = {
  PENDING: "warning",
  APPROVED: "success",
  EXECUTED: "success",
  REFUSED: "danger",
  EXPIRED: "neutral",
} as const;

/**
 * Four eyes (guide A3): requests waiting for the admin's decision, their own
 * requests, and decided ones. Requests are made from the screens that need
 * them (credit adjustments, IP reveals) as those steps arrive.
 */
export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { access } = await requirePermission(null);
  const { view: v } = await searchParams;
  const view = VIEWS.find((x) => x.key === v)?.key ?? "pending";
  const items = await listApprovals(access, view);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Approvals"
        description="Some actions need a second person: credit adjustments above the requester's limit (always above 5,000 credits) and revealing a person's sign-in IP addresses. Nobody decides their own request. Unanswered requests expire after 24 hours."
      />
      <nav
        aria-label="Approval lists"
        className="mb-4 flex gap-4 border-b text-sm"
      >
        {VIEWS.map((x) => (
          <Link
            key={x.key}
            href={`/approvals?view=${x.key}`}
            aria-current={x.key === view ? "page" : undefined}
            className={`-mb-px border-b-2 px-1 py-2 ${x.key === view ? "border-foreground font-medium" : "text-muted-foreground border-transparent"}`}
          >
            {x.label}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <EmptyState
          title={
            view === "pending"
              ? "Nothing is waiting for your decision"
              : "No requests"
          }
          description={
            view === "pending"
              ? "When another staff member requests an approval you can decide, it will appear here."
              : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((r) => (
            <li key={r.id} className="bg-card rounded-lg border p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {APPROVAL_KIND_LABELS[r.kind]}
                </span>
                <StatusBadge tone={STATUS_TONE[r.status]} dot>
                  {r.status.toLowerCase()}
                </StatusBadge>
              </div>
              <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground inline">
                    Person (Klecx id):{" "}
                  </dt>
                  <dd className="inline font-mono text-xs">
                    {access.permissions.has("users.read") ? (
                      <Link
                        href={personPath(r.targetUserId)}
                        className="underline-offset-4 hover:underline"
                      >
                        {r.targetUserId}
                      </Link>
                    ) : (
                      r.targetUserId
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Asked by: </dt>
                  <dd className="inline">{r.requester.name}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Change: </dt>
                  <dd className="inline font-mono text-xs">
                    {r.payload &&
                    typeof r.payload === "object" &&
                    !Array.isArray(r.payload)
                      ? Object.entries(r.payload)
                          .map(([k, val]) => `${k}=${String(val)}`)
                          .join(", ") || "—"
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground inline">Asked: </dt>
                  <dd className="inline">
                    <DateTime value={r.createdAt} />
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground inline">Reason: </dt>
                  <dd className="inline break-words">{r.reason}</dd>
                </div>
                {r.status === "PENDING" ? (
                  <div>
                    <dt className="text-muted-foreground inline">Expires: </dt>
                    <dd className="inline">
                      <DateTime value={r.expiresAt} />
                    </dd>
                  </div>
                ) : null}
                {r.decider ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground inline">
                      Decided by:{" "}
                    </dt>
                    <dd className="inline">
                      {r.decider.name}, <DateTime value={r.decidedAt} />
                      {r.decisionNote ? ` — ${r.decisionNote}` : ""}
                    </dd>
                  </div>
                ) : null}
                {r.status === "APPROVED" && r.validUntil ? (
                  <div>
                    <dt className="text-muted-foreground inline">
                      {r.kind === "ip_reveal"
                        ? "Visible until: "
                        : "Can run until: "}
                    </dt>
                    <dd className="inline">
                      <DateTime value={r.validUntil} />
                    </dd>
                  </div>
                ) : null}
                {r.executedAt ? (
                  <div>
                    <dt className="text-muted-foreground inline">Ran: </dt>
                    <dd className="inline">
                      <DateTime value={r.executedAt} />
                    </dd>
                  </div>
                ) : null}
              </dl>
              {r.canDecide ? <DecideApproval approvalId={r.id} /> : null}
              {/* Step 5.2: an approved credit adjustment runs once, by the requester or the approver. */}
              {r.kind === "credit_adjustment" &&
              r.status === "APPROVED" &&
              r.validUntil &&
              r.validUntil > new Date() &&
              access.permissions.has("credits.adjust") &&
              (r.requester.id === access.adminId || r.decider?.id === access.adminId) ? (
                <div className="mt-3 flex justify-end">
                  <RunAdjustmentButton
                    approvalId={r.id}
                    target={`Klecx account ${r.targetUserId}`}
                    change={
                      r.payload && typeof r.payload === "object" && !Array.isArray(r.payload)
                        ? `${String((r.payload as Record<string, unknown>).delta)} credits, ${String((r.payload as Record<string, unknown>).category)}`
                        : "the approved change"
                    }
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
