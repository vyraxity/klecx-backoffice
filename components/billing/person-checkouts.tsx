import Link from "next/link";
import type { Actor } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getUserCheckouts, listBillingEvents } from "@/server/services/billing-events";
import { CHECKOUT_STATE_LABELS } from "@/lib/schemas/klecx/billing-events";
import { billingEventPath, billingEventReasonLabel, billingEventStatusView, intervalLabel, planLabel } from "@/lib/billing/labels";
import { DateTime, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { BillingEventsTable } from "@/components/billing/billing-events-table";

const EVENTS_SHOWN = 20;

/**
 * The person's Billing tab, Step 5.3 part (`billing.read`): **Checkouts**
 * with the events that carry each checkout's id side by side ("I paid but my
 * plan isn't active"), the events that matched nobody but name the person's
 * email as the buyer, and the person's latest billing events. Re-run with
 * `billing.manage`.
 */
export async function PersonCheckouts({ actor, userId, manage, linkPeople }: { actor: Actor; userId: string; manage: boolean; linkPeople: boolean }) {
  const [checkouts, events] = await Promise.all([
    klecxResult(() => getUserCheckouts(actor, userId)),
    klecxResult(() => listBillingEvents(actor, { userId, limit: EVENTS_SHOWN })),
  ]);

  return (
    <>
      <section aria-labelledby="checkouts-heading" className="flex flex-col gap-2">
        <h2 id="checkouts-heading" className="text-sm font-semibold">
          Checkouts
        </h2>
        <p className="text-muted-foreground text-xs">
          Each checkout the person started in Klecx, with the Creem events that carry its id. A paid checkout without an applied event is
          what &ldquo;I paid but my plan isn&apos;t active&rdquo; looks like: open the event and re-run it.
        </p>
        {checkouts.error ? (
          <KlecxErrorBox error={checkouts.error} />
        ) : checkouts.data.checkouts.length === 0 ? (
          <p className="text-muted-foreground text-sm">No checkout started.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">Checkouts, newest first, with their events</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Started</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Plan</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">State</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Events</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Consent</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Checkout id</th>
                </tr>
              </thead>
              <tbody>
                {checkouts.data.checkouts.map((c) => {
                  const state = CHECKOUT_STATE_LABELS[c.state];
                  return (
                    <tr key={c.id} className="border-t align-top">
                      <td className="px-3 py-2 whitespace-nowrap">
                        <DateTime value={c.createdAt} />
                      </td>
                      <td className="px-3 py-2">
                        {planLabel(c.plan)} · {intervalLabel(c.interval)}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge tone={state.tone} dot>
                          {state.label}
                        </StatusBadge>
                      </td>
                      <td className="px-3 py-2">
                        {c.events.length === 0 ? (
                          <span className="text-muted-foreground">None</span>
                        ) : (
                          <ul className="flex flex-col gap-1">
                            {c.events.map((e) => {
                              const s = billingEventStatusView(e);
                              const why = billingEventReasonLabel(e.reason);
                              return (
                                <li key={e.id}>
                                  <Link href={billingEventPath(e.id)} className="font-mono text-xs underline underline-offset-2">
                                    {e.type}
                                  </Link>{" "}
                                  <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                                  {why ? <span className="text-muted-foreground text-xs"> {why}</span> : null}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {c.consent ? (
                          <>
                            Given (wording {c.consent.version})
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="text-muted-foreground px-3 py-2 font-mono text-xs">
                        <span className="block">{c.id}</span>
                        {c.providerCheckoutId ? <span className="block">{c.providerCheckoutId}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {checkouts.data && checkouts.data.unmatchedEvents.length > 0 ? (
        <section aria-labelledby="unmatched-heading" className="flex flex-col gap-2">
          <h2 id="unmatched-heading" className="text-sm font-semibold">
            Events that matched nobody, with this person&apos;s email as the buyer
          </h2>
          <p className="text-muted-foreground text-xs">
            Klecx never matches by email on its own. If the person confirms this payment is theirs, re-run it for them.
          </p>
          <BillingEventsTable
            events={checkouts.data.unmatchedEvents}
            caption="Unmatched events naming this person's email"
            linkPeople={linkPeople}
            manage={manage}
            forUserId={userId}
            hidePerson
          />
        </section>
      ) : null}

      <section aria-labelledby="events-heading" className="flex flex-col gap-2">
        <h2 id="events-heading" className="text-sm font-semibold">
          Billing events
        </h2>
        {events.error ? (
          <KlecxErrorBox error={events.error} />
        ) : events.data.items.length === 0 ? (
          <p className="text-muted-foreground text-sm">No billing event applied to this person.</p>
        ) : (
          <>
            <BillingEventsTable
              events={events.data.items}
              caption={`This person's latest ${EVENTS_SHOWN} billing events, newest first`}
              linkPeople={linkPeople}
              manage={manage}
              hidePerson
            />
            {events.data.nextCursor ? (
              <p className="text-muted-foreground text-xs">Showing the latest {EVENTS_SHOWN}.</p>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
