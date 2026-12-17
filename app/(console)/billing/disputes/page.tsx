import type { Metadata } from "next";
import Link from "next/link";
import { actorFor, requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listDisputes } from "@/server/services/subscriptions";
import { personPath } from "@/lib/routes/people";
import { intervalLabel, planLabel } from "@/lib/billing/labels";
import { DateTime, EmptyState, PageHeader } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { SubscriptionActionButton } from "@/components/billing/subscription-action-button";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Disputes" };

/**
 * Billing → **Disputes** (guide Step 5.1, `ADMIN_CONSOLE.md` §1,
 * `billing.read`): every DISPUTED subscription. While disputed, the account's
 * credits are frozen and no Creem event lifts it; **Clear dispute**
 * (`billing.manage`) sets the status the dispute ended with.
 */
export default async function DisputesPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const { access } = await requirePermission("billing.read");
  const { cursor } = await searchParams;
  const actor = await actorFor();
  const res = await klecxResult(() => listDisputes(actor, cursor));
  const manage = access.permissions.has("billing.manage");
  const people = access.permissions.has("users.read");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Disputes"
        description="Subscriptions with an open payment dispute. Their credits are frozen until the dispute is cleared here."
      />
      {res.error ? (
        <KlecxErrorBox error={res.error} />
      ) : res.data.items.length === 0 ? (
        <EmptyState title="No open disputes" description="No subscription is disputed right now." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">Disputed subscriptions, newest change first</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Person</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Plan</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Disputed</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Period ends</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">Creem subscription</th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {res.data.items.map((s) => (
                  <tr key={s.id} className="border-t align-top">
                    <td className="px-3 py-2 font-mono text-xs">
                      {people ? (
                        <Link href={personPath(s.userId, "billing")} className="underline underline-offset-2">
                          {s.userId}
                        </Link>
                      ) : (
                        s.userId
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {planLabel(s.plan)} · {intervalLabel(s.interval)}
                    </td>
                    <td className="px-3 py-2">{s.disputedAt ? <DateTime value={s.disputedAt} /> : <DateTime value={s.updatedAt} />}</td>
                    <td className="px-3 py-2">{s.currentPeriodEnd ? <DateTime value={s.currentPeriodEnd} /> : "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{s.providerSubscriptionId ?? "—"}</td>
                    <td className="px-3 py-2 text-end">
                      <div className="flex flex-wrap justify-end gap-2">
                        <a
                          href={`/api/subscriptions/${encodeURIComponent(s.id)}/dispute-evidence?userId=${encodeURIComponent(s.userId)}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          Download evidence
                        </a>
                        {manage && s.actions.clearDispute ? (
                          <SubscriptionActionButton kind="clear_dispute" userId={s.userId} subscriptionId={s.id} target={`Klecx account ${s.userId}`} />
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-2">
            <p className="text-muted-foreground text-sm">{res.data.total} disputed in all.</p>
            {cursor ? (
              <Link href="/billing/disputes" className={buttonVariants({ variant: "outline", size: "sm" })}>
                First page
              </Link>
            ) : null}
            {res.data.nextCursor ? (
              <Link
                href={`/billing/disputes?cursor=${encodeURIComponent(res.data.nextCursor)}`}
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
