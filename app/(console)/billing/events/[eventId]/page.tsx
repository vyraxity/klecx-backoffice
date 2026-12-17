import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getBillingEvent } from "@/server/services/billing-events";
import { BILLING_EVENT_REASON_LABELS } from "@/lib/schemas/klecx/billing-events";
import { billingEventStatusView, intervalLabel, planLabel } from "@/lib/billing/labels";
import { personPath } from "@/lib/routes/people";
import { DateTime, KeyValue, PageHeader, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { RerunEventButton } from "@/components/billing/rerun-event-button";

export const metadata: Metadata = { title: "Billing event" };

/**
 * One billing event (guide Step 5.3, `billing.read`): what Klecx did with it,
 * the ids it carries, the checkout it names, the stored payload (the buyer's
 * email masked and name/address hidden without `users.pii`), earlier re-runs,
 * and with `billing.manage` **Re-run** (or, for an event that matched nobody,
 * **Re-run for a person**: a suggested account with the buyer's email, or an
 * id typed by the admin).
 */
export default async function BillingEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { access } = await requirePermission("billing.read");
  const eventId = decodeURIComponent((await params).eventId);
  const actor = await actorFor();
  const res = await klecxResult(() => getBillingEvent(actor, eventId));
  const manage = access.permissions.has("billing.manage");
  const people = access.permissions.has("users.read");

  if (res.error) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Billing event" />
        <KlecxErrorBox error={res.error} />
      </div>
    );
  }
  const e = res.data;
  const status = billingEventStatusView(e);
  const reason = e.reason ? BILLING_EVENT_REASON_LABELS[e.reason] : null;
  const person = (id: string) =>
    people ? (
      <Link href={personPath(id, "billing")} className="underline underline-offset-2">
        {id}
      </Link>
    ) : (
      id
    );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={e.type}
        description={`Creem event ${e.providerEventId}`}
        actions={
          <Link href="/billing/events" className="text-sm underline underline-offset-2">
            Back to the inbox
          </Link>
        }
      />

      <KeyValue
        title="What Klecx did"
        items={[
          {
            label: "Status",
            value: (
              <StatusBadge tone={status.tone} dot>
                {status.label}
              </StatusBadge>
            ),
          },
          ...(e.reason
            ? [{ label: "Ignored because", value: reason ? `${reason.label}: ${reason.help}` : e.reason }]
            : []),
          ...(e.error ? [{ label: "Error", value: e.error, mono: true }] : []),
          { label: "Person", value: e.userId ? person(e.userId) : "Matched nobody", mono: Boolean(e.userId) },
          { label: "Received", value: <DateTime value={e.receivedAt} /> },
          { label: "Processed", value: e.processedAt ? <DateTime value={e.processedAt} /> : "—" },
          { label: "Checkout id (request_id)", value: e.requestId ?? "—", mono: true },
          { label: "Creem customer", value: e.providerCustomerId ?? "—", mono: true },
          { label: "Creem subscription", value: e.providerSubscriptionId ?? "—", mono: true },
          { label: "Creem transaction", value: e.transactionId ?? "—", mono: true },
          { label: "Klecx event id", value: e.id, mono: true },
        ]}
      />

      <section aria-labelledby="checkout-heading" className="bg-card flex flex-col gap-2 rounded-lg border p-4 text-sm">
        <h2 id="checkout-heading" className="font-semibold">
          Checkout
        </h2>
        {e.checkout ? (
          <p>
            Started by {person(e.checkout.userId)} for {planLabel(e.checkout.plan)} · {intervalLabel(e.checkout.interval)} on{" "}
            <DateTime value={e.checkout.createdAt} />.
          </p>
        ) : e.requestId ? (
          <p className="text-muted-foreground">
            The event names checkout <span className="font-mono">{e.requestId}</span>, which Klecx doesn&apos;t have.
          </p>
        ) : (
          <p className="text-muted-foreground">
            The event carries no Klecx checkout id (a payment link from Creem&apos;s dashboard, or an event that isn&apos;t a checkout).
          </p>
        )}
      </section>

      {manage && (e.actions.rerun || e.actions.rerunForPerson) ? (
        <section aria-labelledby="rerun-heading" className="bg-card flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <h2 id="rerun-heading" className="font-semibold">
            Re-run
          </h2>
          {e.actions.rerunForPerson ? (
            <>
              <p className="text-muted-foreground">
                This event matched no Klecx account. If the person&apos;s checkout is back in Klecx, a plain re-run finds them.
                Otherwise apply it to the person, after comparing the buyer with their checkouts (their Billing tab).
              </p>
              {e.suggestedUsers.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p>Accounts with the buyer&apos;s email (a suggestion: Klecx never matches by email by itself):</p>
                  <ul className="flex flex-col gap-2">
                    {e.suggestedUsers.map((u) => (
                      <li key={u.userId} className="flex flex-wrap items-center gap-3">
                        <span className="font-mono text-xs">{person(u.userId)}</span>
                        <span className="text-muted-foreground">{u.email}</span>
                        <RerunEventButton
                          eventId={e.id}
                          providerEventId={e.providerEventId}
                          eventUserId={null}
                          forPerson={{ mode: "fixed", userId: u.userId }}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <RerunEventButton eventId={e.id} providerEventId={e.providerEventId} eventUserId={null} />
                <RerunEventButton eventId={e.id} providerEventId={e.providerEventId} eventUserId={null} forPerson={{ mode: "ask" }} />
              </div>
            </>
          ) : (
            <div>
              <RerunEventButton eventId={e.id} providerEventId={e.providerEventId} eventUserId={e.userId} />
            </div>
          )}
        </section>
      ) : null}

      <section aria-labelledby="payload-heading" className="flex flex-col gap-2">
        <h2 id="payload-heading" className="text-sm font-semibold">
          Payload
        </h2>
        <p className="text-muted-foreground text-xs">
          As Creem sent it{e.payloadMasked ? ", with the buyer's email masked and their name and address hidden (needs the personal-details permission)" : ""}.
        </p>
        <pre className="bg-muted/50 max-h-[32rem] overflow-auto rounded-lg border p-3 font-mono text-xs">
          {JSON.stringify(e.payload, null, 2)}
        </pre>
      </section>

      <section aria-labelledby="reruns-heading" className="flex flex-col gap-2">
        <h2 id="reruns-heading" className="text-sm font-semibold">
          Re-runs
        </h2>
        {e.reruns.length === 0 ? (
          <p className="text-muted-foreground text-sm">None.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">Re-runs of this event, newest first</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">When</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">By</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Before</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">After</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">For person</th>
                </tr>
              </thead>
              <tbody>
                {e.reruns.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-3 py-2">
                      <DateTime value={r.createdAt} />
                    </td>
                    <td className="px-3 py-2">{r.adminEmail ?? r.adminId ?? "—"}</td>
                    <td className="px-3 py-2">{r.previousStatus ?? "—"}</td>
                    <td className="px-3 py-2">
                      {r.status ?? "—"}
                      {r.outcomeReason ? ` (${r.outcomeReason})` : ""}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.forUserId ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
