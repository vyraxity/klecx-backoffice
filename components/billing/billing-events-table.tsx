import Link from "next/link";
import type { KlecxBillingEvent } from "@/lib/schemas/klecx/billing-events";
import { billingEventPath, billingEventReasonLabel, billingEventStatusView } from "@/lib/billing/labels";
import { personPath } from "@/lib/routes/people";
import { DateTime, StatusBadge } from "@/components/shared";
import { RerunEventButton } from "@/components/billing/rerun-event-button";

type Props = {
  events: readonly KlecxBillingEvent[];
  caption: string;
  /** Link each person's id to their Billing tab (`users.read`). */
  linkPeople: boolean;
  /** Show Re-run buttons (`billing.manage`). */
  manage: boolean;
  /** On a person's page: offer "Re-run for <them>" on events that matched nobody. */
  forUserId?: string;
  /** Hide the person column (on a person's page). */
  hidePerson?: boolean;
};

/** A list of billing events (Step 5.3): Events inbox, the person's Billing tab. No payloads here. */
export function BillingEventsTable({ events, caption, linkPeople, manage, forUserId, hidePerson }: Props) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50">
          <tr>
            <th scope="col" className="px-3 py-2 text-start font-medium">Received</th>
            <th scope="col" className="px-3 py-2 text-start font-medium">Type</th>
            <th scope="col" className="px-3 py-2 text-start font-medium">Status</th>
            {hidePerson ? null : <th scope="col" className="px-3 py-2 text-start font-medium">Person</th>}
            <th scope="col" className="px-3 py-2 text-start font-medium">Creem ids</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const status = billingEventStatusView(e);
            const why = billingEventReasonLabel(e.reason);
            return (
              <tr key={e.id} className="border-t align-top">
                <td className="px-3 py-2 whitespace-nowrap">
                  <Link href={billingEventPath(e.id)} className="underline underline-offset-2">
                    <DateTime value={e.receivedAt} />
                  </Link>
                </td>
                <td className="px-3 py-2 font-mono text-xs">{e.type}</td>
                <td className="px-3 py-2">
                  <StatusBadge tone={status.tone} dot>
                    {status.label}
                  </StatusBadge>
                  {why ? <span className="text-muted-foreground block text-xs">{why}</span> : null}
                  {e.error ? <span className="text-muted-foreground block max-w-64 truncate text-xs" title={e.error}>{e.error}</span> : null}
                </td>
                {hidePerson ? null : (
                  <td className="px-3 py-2 font-mono text-xs">
                    {e.userId ? (
                      linkPeople ? (
                        <Link href={personPath(e.userId, "billing")} className="underline underline-offset-2">
                          {e.userId}
                        </Link>
                      ) : (
                        e.userId
                      )
                    ) : (
                      "—"
                    )}
                  </td>
                )}
                <td className="text-muted-foreground px-3 py-2 font-mono text-xs">
                  <span className="block">{e.providerEventId}</span>
                  {e.providerSubscriptionId ? <span className="block">{e.providerSubscriptionId}</span> : null}
                  {e.requestId ? <span className="block">checkout {e.requestId}</span> : null}
                </td>
                <td className="px-3 py-2 text-end">
                  {manage ? (
                    <span className="inline-flex flex-col items-end gap-2">
                      {forUserId && e.actions.rerunForPerson ? (
                        <RerunEventButton
                          eventId={e.id}
                          providerEventId={e.providerEventId}
                          eventUserId={e.userId}
                          forPerson={{ mode: "fixed", userId: forUserId }}
                        />
                      ) : e.actions.rerun ? (
                        <RerunEventButton eventId={e.id} providerEventId={e.providerEventId} eventUserId={e.userId} />
                      ) : null}
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
