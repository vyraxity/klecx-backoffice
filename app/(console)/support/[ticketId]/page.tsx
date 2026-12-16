import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getSupportTicket, listTicketNotes } from "@/server/services/support";
import { loadActor } from "@/app/(console)/people/[userId]/load";
import { personPath } from "@/lib/routes/people";
import { formatUtc } from "@/lib/format/date";
import {
  TICKET_STATUS_TONES,
  isWaiting,
  ticketAge,
  ticketStatusLabel,
  ticketTopicLabel,
} from "@/lib/support/tickets";
import { DateTime, KeyValue, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { TicketStatusForm } from "@/components/support/ticket-status-form";
import { TicketNotesPanel } from "@/components/support/ticket-notes-panel";
import type { KlecxSupportTicket } from "@/lib/schemas/klecx/support";

export const metadata: Metadata = { title: "Support ticket" };

const REFUND_RULES: Record<string, string> = {
  first_purchase_14d: "First purchase, within 14 days and under 20 % of credits used",
  renewal_7d: "Renewal, within 7 days and no credits used",
  error: "Error or duplicate charge (always refunded)",
};

function bytes(n: number) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

function PersonSummary({ t, canOpenPerson }: { t: KlecxSupportTicket; canOpenPerson: boolean }) {
  const p = t.person;
  if (!t.userId) {
    return (
      <p className="text-muted-foreground text-sm">
        Sent while signed out: only the email typed is known. Search for it in People to find an account.
      </p>
    );
  }
  if (!p) {
    return <p className="text-muted-foreground text-sm">This account no longer exists in Klecx.</p>;
  }
  return (
    <KeyValue
      variant="plain"
      columns={2}
      items={[
        {
          label: "Account",
          value: canOpenPerson ? (
            <Link href={personPath(p.id)} className="underline-offset-4 hover:underline">
              Open the person&apos;s page
            </Link>
          ) : (
            <span className="font-mono text-xs">{p.id}</span>
          ),
        },
        { label: "Plan in effect", value: p.effectivePlan },
        {
          label: "Subscription",
          value: p.subscription
            ? `${p.subscription.plan} · ${p.subscription.status}${p.subscription.cancelAtPeriodEnd ? " · cancels at period end" : ""}`
            : "None",
        },
        {
          label: "Period ends",
          value: p.subscription?.currentPeriodEnd ? <DateTime value={p.subscription.currentPeriodEnd} format="date" /> : null,
        },
        {
          label: "Account state",
          value:
            [p.deleted ? "Deleted" : null, p.suspended ? "Suspended" : null].filter(Boolean).join(", ") || "Active",
        },
      ]}
    />
  );
}

function RefundCheck({ refund }: { refund: NonNullable<KlecxSupportTicket["refund"]> }) {
  return (
    <section aria-labelledby="refund-heading" className="bg-card rounded-lg border p-4">
      <h2 id="refund-heading" className="mb-1 font-medium">
        Refund check (as of now)
      </h2>
      <p className="text-muted-foreground mb-3 text-xs">
        Klecx&apos;s refund policy applied to the latest payment. Refunds are made in Creem.
      </p>
      <KeyValue
        variant="plain"
        columns={2}
        items={[
          {
            label: "Eligible",
            value: (
              <StatusBadge tone={refund.eligible ? "success" : "neutral"}>
                {refund.eligible ? "Yes" : "No"}
              </StatusBadge>
            ),
          },
          { label: "Rule", value: refund.rule ? REFUND_RULES[refund.rule] ?? refund.rule : "No payment" },
          { label: "Paid", value: refund.paidAt ? <DateTime value={refund.paidAt} /> : null },
          { label: "Days since payment", value: refund.daysSincePayment ?? null },
          { label: "Plan credits used", value: refund.creditsUsedPct !== null ? `${refund.creditsUsedPct} %` : null },
          { label: "Payment number", value: refund.paymentNumber },
          { label: "Earlier refunds", value: refund.previousRefunds },
        ]}
      />
    </section>
  );
}

/**
 * Support → a ticket (guide Step 4.5, `support.read`): what the person wrote
 * to support, their screenshots (links valid 10 minutes), their plan and, for
 * billing requests, the refund check; the status (`support.manage`) and
 * internal notes on the ticket.
 */
export default async function SupportTicketPage({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const { access } = await requirePermission("support.read");
  const ticketId = decodeURIComponent((await params).ticketId);
  const actor = await loadActor();
  const [result, notes] = await Promise.all([
    klecxResult(() => getSupportTicket(actor, ticketId)),
    listTicketNotes(actor, ticketId),
  ]);
  const canManage = access.permissions.has("support.manage");
  const canOpenPerson = access.permissions.has("users.read");

  if (result.error) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader
          title="Support ticket"
          breadcrumbs={[{ label: "Support inbox", href: "/support" }, { label: ticketId }]}
        />
        <KlecxErrorBox error={result.error} />
      </div>
    );
  }
  const t = result.data;
  const d = t.diagnostics;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title={`${ticketTopicLabel(t.topic)} request`}
        breadcrumbs={[{ label: "Support inbox", href: "/support" }, { label: ticketTopicLabel(t.topic) }]}
        description={`From ${t.email} · sent ${formatUtc(t.createdAt)}${isWaiting(t.status) ? ` · waiting ${ticketAge(t.createdAt)}` : ""}. Reply by email from the support mailbox.`}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="message-heading" className="bg-card rounded-lg border p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id="message-heading" className="font-medium">
                Message
              </h2>
              <StatusBadge tone={TICKET_STATUS_TONES[t.status]} dot>
                {ticketStatusLabel(t.status)}
              </StatusBadge>
            </div>
            <p className="text-sm break-words whitespace-pre-wrap" data-testid="ticket-message">
              {t.message}
            </p>
            <p className="text-muted-foreground mt-3 font-mono text-xs">Ref. {t.id}</p>
          </section>

          {t.screenshots.length > 0 ? (
            <section aria-labelledby="shots-heading" className="bg-card rounded-lg border p-4">
              <h2 id="shots-heading" className="mb-1 font-medium">
                Screenshots
              </h2>
              <p className="text-muted-foreground mb-3 text-xs">
                Links work for 10 minutes{t.screenshotLinksExpireAt ? <> (until <DateTime value={t.screenshotLinksExpireAt} format="time" />)</> : null}: reload the page for new ones. Klecx deletes screenshots on <DateTime value={t.screenshotsDeleteAfter} format="date" />.
              </p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {t.screenshots.map((s, i) => (
                  <li key={s.id} className="rounded-md border p-2 text-xs">
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="block">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a signed, expiring link on Cloudinary; next/image would proxy and cache it */}
                        <img
                          src={s.url}
                          alt={`Screenshot ${i + 1} of the person's request`}
                          className="bg-muted max-h-64 w-full rounded object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </a>
                    ) : (
                      <p className="text-muted-foreground">The link couldn&apos;t be created. Reload the page.</p>
                    )}
                    <p className="text-muted-foreground mt-1">
                      {s.mime.replace("image/", "").toUpperCase()}
                      {s.width && s.height ? ` · ${s.width}×${s.height}` : ""} · {bytes(s.bytes)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {t.refund ? <RefundCheck refund={t.refund} /> : null}

          {d ? (
            <section aria-labelledby="diag-heading" className="bg-card rounded-lg border p-4">
              <h2 id="diag-heading" className="mb-3 font-medium">
                Diagnostics the person attached
              </h2>
              <KeyValue
                variant="plain"
                columns={2}
                items={[
                  { label: "App version", value: d.appVersion },
                  { label: "Build", value: d.build, mono: true },
                  { label: "Browser", value: d.userAgent, span: "full" },
                  { label: "Language", value: d.language },
                  { label: "Time zone", value: d.timeZone },
                  { label: "Screen", value: d.screen },
                  { label: "Signed in", value: d.hasActiveSession === null ? null : d.hasActiveSession ? "Yes" : "No" },
                  { label: "Their clock", value: d.clientTimestamp },
                ]}
              />
            </section>
          ) : null}

          {notes ? <TicketNotesPanel ticketId={t.id} notes={notes} canWrite={canManage} /> : null}
        </div>

        <aside className="space-y-6">
          <section aria-labelledby="status-heading" className="bg-card rounded-lg border p-4">
            <h2 id="status-heading" className="mb-3 font-medium">
              Status
            </h2>
            {canManage ? (
              <TicketStatusForm ticketId={t.id} status={t.status} />
            ) : (
              <StatusBadge tone={TICKET_STATUS_TONES[t.status]} dot>
                {ticketStatusLabel(t.status)}
              </StatusBadge>
            )}
            <p className="text-muted-foreground mt-3 text-xs">
              The person sees the status in Klecx under Settings → Support.
            </p>
          </section>
          <section aria-labelledby="person-heading" className="bg-card rounded-lg border p-4">
            <h2 id="person-heading" className="mb-3 font-medium">
              The person
            </h2>
            <PersonSummary t={t} canOpenPerson={canOpenPerson} />
          </section>
        </aside>
      </div>
    </div>
  );
}
