import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { isTicketStatus, listSupportTickets } from "@/server/services/support";
import { loadActor } from "@/app/(console)/people/[userId]/load";
import { EmptyState, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { TicketTable } from "@/components/support/ticket-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  TICKET_STATUSES,
  TICKET_TOPICS,
  type TicketStatus,
} from "@/lib/schemas/klecx/support";
import { ticketStatusLabel, ticketTopicLabel } from "@/lib/support/tickets";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Support inbox" };

type Search = { status?: string; topic?: string; order?: string; cursor?: string };

function inboxHref(s: { status: string; topic?: string; order?: string; cursor?: string }) {
  const p = new URLSearchParams();
  p.set("status", s.status);
  if (s.topic) p.set("topic", s.topic);
  if (s.order === "newest") p.set("order", "newest");
  if (s.cursor) p.set("cursor", s.cursor);
  return `/support?${p.toString()}`;
}

/**
 * Support → Inbox (guide Step 4.5, `support.read`). Klecx's support tickets,
 * open ones first by default, oldest first so the longest wait is on top, by
 * status and topic. Replies go by email from the support mailbox.
 */
export default async function SupportInboxPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const { access } = await requirePermission("support.read");
  const sp = await searchParams;
  const status: TicketStatus | "all" =
    sp.status === "all" ? "all" : isTicketStatus(sp.status) ? sp.status : "OPEN";
  const topic = sp.topic && sp.topic.length <= 100 ? sp.topic : undefined;
  const order = sp.order === "newest" ? "newest" : "oldest";
  const actor = await loadActor();
  const result = await klecxResult(() =>
    listSupportTickets(actor, {
      status: status === "all" ? undefined : status,
      topic,
      order,
      cursor: sp.cursor,
    })
  );
  const counts = result.data?.counts;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;
  const tabs: { key: TicketStatus | "all"; label: string; count: number | null }[] = [
    ...TICKET_STATUSES.map((s) => ({ key: s, label: ticketStatusLabel(s), count: counts?.[s] ?? null })),
    { key: "all", label: "All", count: total },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Support inbox"
        description={`Requests people sent from Klecx's support form. Reply by email from the support mailbox, then set the status here: the person sees it in Settings → Support.${access.permissions.has("users.pii") ? "" : " Emails are masked without the users.pii permission."}`}
      />

      <nav aria-label="Ticket status" className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={inboxHref({ status: t.key, topic, order })}
            aria-current={t.key === status ? "page" : undefined}
            className={cn(
              "rounded-md border px-3 py-1.5 text-sm",
              t.key === status ? "bg-primary text-primary-foreground" : "hover:bg-muted"
            )}
          >
            {t.label}
            {t.count !== null ? <span className="ml-1 tabular-nums opacity-80">({t.count})</span> : null}
          </Link>
        ))}
      </nav>

      <form action="/support" method="get" className="mb-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="status" value={status} />
        <div className="flex flex-col gap-1">
          <Label htmlFor="inbox-topic">Topic</Label>
          <select
            id="inbox-topic"
            name="topic"
            defaultValue={topic ?? ""}
            className="bg-background h-9 rounded-md border px-2 text-sm"
          >
            <option value="">All topics</option>
            {TICKET_TOPICS.map((t) => (
              <option key={t} value={t}>
                {ticketTopicLabel(t)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inbox-order">Order</Label>
          <select
            id="inbox-order"
            name="order"
            defaultValue={order}
            className="bg-background h-9 rounded-md border px-2 text-sm"
          >
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
          </select>
        </div>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {result.error ? (
        <KlecxErrorBox error={result.error} />
      ) : result.data.items.length === 0 ? (
        <EmptyState
          title={sp.cursor ? "No more tickets" : "Nothing here"}
          description={
            status === "OPEN" && !topic
              ? "No open support requests."
              : "No tickets match these filters."
          }
        />
      ) : (
        <>
          <TicketTable items={result.data.items} caption="Support tickets" />
          <div className="mt-4 flex gap-2">
            {sp.cursor ? (
              <Link
                href={inboxHref({ status, topic, order })}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                First page
              </Link>
            ) : null}
            {result.data.nextCursor ? (
              <Link
                href={inboxHref({ status, topic, order, cursor: result.data.nextCursor })}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Next page
              </Link>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
