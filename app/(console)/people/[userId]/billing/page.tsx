import type { Metadata } from "next";
import { requirePermission } from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { getUserSubscription } from "@/server/services/subscriptions";
import { DateTime, EmptyState, KeyValue, StatusBadge } from "@/components/shared";
import { KlecxErrorBox } from "@/components/people/klecx-error";
import { SubscriptionActionButton } from "@/components/billing/subscription-action-button";
import { REFUND_RULE_LABELS, formatCents, intervalLabel, planLabel, subscriptionStatusView } from "@/lib/billing/labels";
import { buttonVariants } from "@/components/ui/button";
import { getIpRevealState } from "@/server/services/people";
import { PersonCheckouts } from "@/components/billing/person-checkouts";
import { loadActor } from "../load";

export const metadata: Metadata = { title: "Person billing" };

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * The person's **Billing** tab (guide Step 5.1, `ADMIN_CONSOLE.md` §1, §5,
 * §6, §12, `billing.read`): the subscription and effective plan, the refund
 * check against the policy, recorded refund approvals, dispute evidence
 * download (Step 5.4, `ADMIN_CONSOLE.md` §2), and with `billing.manage` the
 * actions (cancel at period end / now, change plan with a preview of the
 * credits, clear a dispute, record a refund approval).
 * Step 5.3: this person's checkouts (with their events side by side) and
 * billing events below, also when there is no subscription.
 */
export default async function PersonBillingPage({ params }: { params: Promise<{ userId: string }> }) {
  const { access } = await requirePermission("billing.read");
  const userId = decodeURIComponent((await params).userId);
  const actor = await loadActor();
  const [res, ipReveal] = await Promise.all([
    klecxResult(() => getUserSubscription(actor, userId)),
    getIpRevealState(actor, userId),
  ]);
  if (res.error) return <KlecxErrorBox error={res.error} />;
  const data = res.data;
  const sub = data.subscription;
  const manage = access.permissions.has("billing.manage");
  const target = `Klecx account ${userId}`;
  const status = sub ? subscriptionStatusView(sub.status) : null;

  return (
    <div className="flex flex-col gap-4">
      {!sub ? (
        <EmptyState
          title="No subscription"
          description={`This person has never subscribed. Effective plan: ${planLabel(data.effectivePlan)}.`}
        />
      ) : (
        <>
          <KeyValue
            title="Subscription"
            description="As Klecx has it (Creem's webhooks keep it in step)."
            items={[
              { label: "Plan", value: `${planLabel(sub.plan)} · ${intervalLabel(sub.interval)}` },
              {
                label: "Status",
                value: (
                  <StatusBadge tone={status!.tone} dot>
                    {status!.label}
                  </StatusBadge>
                ),
              },
              {
                label: "Effective plan",
                value: `${planLabel(data.effectivePlan)}${data.generationBlocked ? " · AI use blocked while disputed" : ""}`,
              },
              { label: "Period started", value: sub.currentPeriodStart ? <DateTime value={sub.currentPeriodStart} /> : "—" },
              {
                label: sub.cancelAtPeriodEnd ? "Ends" : "Renews",
                value: sub.currentPeriodEnd ? <DateTime value={sub.currentPeriodEnd} /> : "—",
              },
              { label: "Cancellation scheduled", value: sub.cancelAtPeriodEnd ? "Yes, at the period end" : "No" },
              { label: "Subscribed", value: <DateTime value={sub.createdAt} /> },
              { label: "Last Creem event", value: sub.lastEventAt ? <DateTime value={sub.lastEventAt} /> : "—" },
              {
                label: "Credits",
                value: data.credits
                  ? `${fmt(data.credits.planBalance)} plan + ${fmt(data.credits.topupBalance)} top-up (allowance: ${planLabel(data.credits.allowancePlan)})${data.credits.frozen ? " · frozen" : ""}`
                  : "No credit account",
              },
              { label: "Creem customer", value: sub.providerCustomerId ?? "—", mono: true },
              { label: "Creem subscription", value: sub.providerSubscriptionId ?? "—", mono: true },
              { label: "Klecx subscription id", value: sub.id, mono: true },
            ]}
          />

          {sub.status === "DISPUTED" ? (
            <section aria-labelledby="dispute-evidence-heading" className="bg-card flex flex-col gap-2 rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id="dispute-evidence-heading" className="text-sm font-semibold">
                    Dispute evidence pack
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    ZIP with billing events, consent to immediate start, credit ledger, usage counts (no content), terms version, and sign-in dates.
                    {ipReveal?.active
                      ? " Your approved IP reveal is active: sign-in IP addresses will be included."
                      : " Sign-in IP addresses are omitted unless you have an approved IP reveal for this person."}
                  </p>
                </div>
                <a
                  href={`/api/subscriptions/${encodeURIComponent(sub.id)}/dispute-evidence?userId=${encodeURIComponent(userId)}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Download evidence
                </a>
              </div>
            </section>
          ) : null}

          {manage ? (
            <section aria-labelledby="billing-actions" className="bg-card flex flex-col gap-3 rounded-lg border p-4">
              <h2 id="billing-actions" className="text-sm font-semibold">
                Actions
              </h2>
              <div className="flex flex-wrap gap-2">
                {sub.actions.cancelAtPeriodEnd ? (
                  <SubscriptionActionButton kind="cancel_period_end" userId={userId} subscriptionId={sub.id} target={target} />
                ) : null}
                {sub.actions.changePlan ? (
                  <SubscriptionActionButton
                    kind="change_plan"
                    userId={userId}
                    subscriptionId={sub.id}
                    target={target}
                    current={{ plan: sub.plan, interval: sub.interval }}
                    balance={data.credits}
                    plans={data.plans}
                  />
                ) : null}
                {sub.actions.clearDispute ? (
                  <SubscriptionActionButton kind="clear_dispute" userId={userId} subscriptionId={sub.id} target={target} />
                ) : null}
                <SubscriptionActionButton kind="refund_approval" userId={userId} subscriptionId={sub.id} target={target} />
                {sub.actions.cancelNow ? (
                  <SubscriptionActionButton kind="cancel_now" userId={userId} subscriptionId={sub.id} target={target} />
                ) : null}
              </div>
              <p className="text-muted-foreground text-xs">
                {sub.cancelAtPeriodEnd
                  ? "A cancellation is scheduled: the plan can't be changed until the person resumes it from Plan & billing."
                  : "Refunds themselves are issued in Creem's dashboard."}
              </p>
            </section>
          ) : null}

          <section aria-labelledby="refund-heading" className="bg-card flex flex-col gap-2 rounded-lg border p-4 text-sm">
            <h2 id="refund-heading" className="font-semibold">
              Refund check
            </h2>
            {data.refund && data.refund.rule ? (
              <>
                <p>
                  <StatusBadge tone={data.refund.eligible ? "success" : "neutral"} dot>
                    {data.refund.eligible ? "Eligible" : "Not eligible"}
                  </StatusBadge>{" "}
                  under <strong>{REFUND_RULE_LABELS[data.refund.rule] ?? data.refund.rule}</strong> for the latest payment
                  {data.refund.paidAt ? (
                    <>
                      {" "}
                      (<DateTime value={data.refund.paidAt} />)
                    </>
                  ) : null}
                  .
                </p>
                <ul className="text-muted-foreground list-disc ps-5">
                  <li>Payment number {data.refund.paymentNumber} on this account; {data.refund.previousRefunds} earlier refund(s).</li>
                  <li>{data.refund.daysSincePayment ?? "—"} day(s) since the payment.</li>
                  <li>{data.refund.creditsUsedPct ?? "—"} % of that payment&apos;s credits used.</li>
                </ul>
              </>
            ) : (
              <p className="text-muted-foreground">No payment to check yet.</p>
            )}
            <p className="text-muted-foreground text-xs">
              Policy: a first purchase within {data.refundPolicy.firstPurchaseDays} days with under{" "}
              {data.refundPolicy.firstPurchaseMaxUsedPct} % of its credits used (once per customer); a renewal within{" "}
              {data.refundPolicy.renewalDays} days with no credits used; errors and duplicate charges always. Other cases are
              support&apos;s call.
            </p>
          </section>

          <section aria-labelledby="approvals-heading" className="flex flex-col gap-2">
            <h2 id="approvals-heading" className="text-sm font-semibold">
              Refund approvals
            </h2>
            {data.refundApprovals.length === 0 ? (
              <p className="text-muted-foreground text-sm">None recorded.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="sr-only">Refund approvals, newest first</caption>
                  <thead className="bg-muted/50">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-start font-medium">When</th>
                      <th scope="col" className="px-3 py-2 text-end font-medium">Amount</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">Check then</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">Approved by</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.refundApprovals.map((a) => (
                      <tr key={a.id} className="border-t align-top">
                        <td className="px-3 py-2">
                          <DateTime value={a.createdAt} />
                        </td>
                        <td className="px-3 py-2 text-end tabular-nums">{a.amountCents === null ? "—" : formatCents(a.amountCents)}</td>
                        <td className="px-3 py-2">
                          {a.eligibleAtApproval === null ? "—" : a.eligibleAtApproval ? "Eligible" : "Not eligible"}
                          {a.ruleAtApproval ? ` · ${REFUND_RULE_LABELS[a.ruleAtApproval] ?? a.ruleAtApproval}` : ""}
                        </td>
                        <td className="px-3 py-2">{a.adminEmail ?? a.adminId ?? "—"}</td>
                        <td className="max-w-80 px-3 py-2 break-words whitespace-pre-wrap">{a.note ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      <PersonCheckouts actor={actor} userId={userId} manage={manage} linkPeople={access.permissions.has("users.read")} />
    </div>
  );
}
