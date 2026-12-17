import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listBillingEvents } from "@/server/services/billing-events";
import {
  BILLING_EVENT_REASON_LABELS,
  BILLING_EVENT_STATUSES,
  BILLING_EVENT_STATUS_LABELS,
} from "@/lib/schemas/klecx/billing-events";
import { EmptyState, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { BillingEventsTable } from "@/components/billing/billing-events-table";
import { Button, buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Billing events" };

type Search = { view?: string; status?: string; type?: string; reason?: string; cursor?: string };

const fieldClass = "bg-card rounded-md border px-3 py-2 text-sm";

/**
 * Billing → **Events inbox** (guide Step 5.3, Klecx `ADMIN_CONSOLE.md` §4,
 * `billing.read`). By default only the events needing a person: failed ones,
 * the ignore reasons Klecx lists as needing attention, and events received but
 * never finished. "All events" shows everything, with filters. Re-run with
 * `billing.manage`.
 */
export default async function BillingEventsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { access } = await requirePermission("billing.read");
  const sp = await searchParams;
  const all = sp.view === "all";
  const actor = await actorFor();
  const res = await klecxResult(() =>
    listBillingEvents(actor, {
      attention: !all,
      status: all ? sp.status : undefined,
      type: all ? sp.type : undefined,
      reason: all ? sp.reason : undefined,
      cursor: sp.cursor,
    })
  );
  const manage = access.permissions.has("billing.manage");
  const people = access.permissions.has("users.read");

  const nextHref = (cursor: string) => {
    const qs = new URLSearchParams();
    if (all) qs.set("view", "all");
    if (all && sp.status) qs.set("status", sp.status);
    if (all && sp.type) qs.set("type", sp.type);
    if (all && sp.reason) qs.set("reason", sp.reason);
    qs.set("cursor", cursor);
    return `/billing/events?${qs}`;
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Billing events"
        description="Creem's webhook events as Klecx stored them. Re-running one processes it again under the same rules: a payment is never granted twice."
      />

      <nav aria-label="Event views" className="flex flex-wrap gap-2">
        <Link
          href="/billing/events"
          aria-current={!all ? "page" : undefined}
          className={buttonVariants({ variant: !all ? "default" : "outline", size: "sm" })}
        >
          Needs attention{res.data ? ` (${res.data.attentionCount.toLocaleString("en-US")})` : ""}
        </Link>
        <Link
          href="/billing/events?view=all"
          aria-current={all ? "page" : undefined}
          className={buttonVariants({ variant: all ? "default" : "outline", size: "sm" })}
        >
          All events
        </Link>
      </nav>

      {all && res.data ? (
        <form method="get" action="/billing/events" className="flex flex-wrap items-end gap-3" aria-label="Filter events">
          <input type="hidden" name="view" value="all" />
          <label className="flex flex-col gap-1 text-sm">
            Status
            <select name="status" defaultValue={sp.status ?? ""} className={fieldClass}>
              <option value="">Any</option>
              {BILLING_EVENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {BILLING_EVENT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Type
            <select name="type" defaultValue={sp.type ?? ""} className={fieldClass}>
              <option value="">Any</option>
              {res.data.types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Ignored because
            <select name="reason" defaultValue={sp.reason ?? ""} className={fieldClass}>
              <option value="">Any</option>
              {Object.entries(BILLING_EVENT_REASON_LABELS).map(([code, r]) => (
                <option key={code} value={code}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" variant="outline">
            Filter
          </Button>
        </form>
      ) : null}

      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : res.data.items.length === 0 ? (
        <EmptyState
          title={all ? "No events" : "Nothing needs attention"}
          description={all ? "No billing event matches these filters." : "Every billing event was applied or ignored for a normal reason."}
        />
      ) : (
        <>
          {!all ? (
            <p className="text-muted-foreground text-sm">
              Needing attention: failed, stuck, or ignored because{" "}
              {res.data.attentionReasons.map((r) => BILLING_EVENT_REASON_LABELS[r]?.label ?? r).join(", ").toLowerCase()}. An
              event leaves this list once a re-run applies it.
            </p>
          ) : null}
          <BillingEventsTable
            events={res.data.items}
            caption={all ? "Billing events, newest first" : "Billing events needing attention, newest first"}
            linkPeople={people}
            manage={manage}
          />
          {res.data.nextCursor ? (
            <Link href={nextHref(res.data.nextCursor)} className={buttonVariants({ variant: "outline", size: "sm" }) + " self-start"}>
              Next page
            </Link>
          ) : null}
        </>
      )}
    </div>
  );
}
