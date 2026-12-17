"use client";

import { useId, useRef, useState } from "react";
import { subscriptionAction } from "@/app/(console)/billing/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { REASON_MIN } from "@/lib/people/account-actions";
import { planChangeKind, previewCredits, type CreditsChoice } from "@/lib/billing/plan-change";
import {
  DISPUTE_RESOLUTIONS,
  PAID_PLANS,
  PLAN_CHANGE_MAX_ADJUST,
  PLAN_LABELS,
  PRORATIONS,
  PRORATION_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  type BillingInterval,
  type DisputeResolution,
  type KlecxPlanCatalogEntry,
  type PaidPlan,
  type Proration,
} from "@/lib/schemas/klecx/subscriptions";

/** The Billing tab's actions (Step 5.1). Labels and effects shown in the confirmation. */
export const SUBSCRIPTION_BUTTONS = {
  cancel_period_end: {
    label: "Cancel at period end",
    title: "Cancel at the end of the period",
    effect:
      "Creem stops renewing the subscription. The plan and its credits stay until the end of the paid period, then the account moves to Free. The person is told by email and in the app; they can undo it from Plan & billing until then.",
    tone: "default",
  },
  cancel_now: {
    label: "Cancel now",
    title: "Cancel now",
    effect:
      "Creem ends the subscription immediately and nothing is refunded by this action (issue refunds in Creem). The paid plan ends at once: leftover plan credits expire and Free starts; collaborators over the Free limit get the 14-day grace. The person is told. A disputed subscription stays Disputed until the dispute is cleared.",
    tone: "danger",
  },
  change_plan: {
    label: "Change plan",
    title: "Change plan",
    effect:
      "Creem moves the subscription to the plan below, billed as chosen. The new plan applies in Klecx at once (allowance, limits; collaborators over a smaller limit get the 14-day grace) and the person is told. Credits change only as chosen.",
    tone: "default",
  },
  clear_dispute: {
    label: "Clear dispute",
    title: "Clear the dispute",
    effect:
      "Sets the subscription to the status the dispute ended with. The person's credits can be used again; the effective plan follows the new status. Credits that expired while it was disputed don't come back: add them with a credit adjustment if needed. Nothing is changed in Creem.",
    tone: "default",
  },
  refund_approval: {
    label: "Record refund approval",
    title: "Record a refund approval",
    effect:
      "Records in Klecx that you approved this refund, with the policy check as it is now. It doesn't refund anything: issue the refund in Creem's dashboard, and its webhook updates the plan and credits.",
    tone: "default",
  },
} as const;

export type SubscriptionButtonKind = keyof typeof SUBSCRIPTION_BUTTONS;

type Props = {
  kind: SubscriptionButtonKind;
  userId: string;
  subscriptionId: string;
  /** Who/what the action is about, shown in the confirmation. */
  target: string;
  /** For change_plan: the current plan, the balance and the catalog. */
  current?: { plan: string; interval: BillingInterval };
  balance?: { planBalance: number; topupBalance: number } | null;
  plans?: readonly KlecxPlanCatalogEntry[];
};

const fieldClass = "bg-card rounded-md border px-3 py-2 text-sm disabled:opacity-50";
const fmt = (n: number) => n.toLocaleString("en-US");

/** One confirmation-backed button of the Billing tab or the Disputes page (Step 5.1). */
export function SubscriptionActionButton({ kind, userId, subscriptionId, target, current, balance, plans }: Props) {
  const def = SUBSCRIPTION_BUTTONS[kind];
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const id = useId();

  // change_plan
  const [plan, setPlan] = useState<PaidPlan>("LITE");
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [proration, setProration] = useState<Proration>("none");
  const [creditsMode, setCreditsMode] = useState<"none" | "set_to_plan" | "adjust">("none");
  const [adjust, setAdjust] = useState("");
  // clear_dispute
  const [resolution, setResolution] = useState<DisputeResolution>("ACTIVE");
  // refund_approval
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const choice: CreditsChoice =
    creditsMode === "adjust" ? { adjust: Number(adjust.trim() === "" ? NaN : adjust) } : creditsMode;
  const target_ = plans?.find((p) => p.key === plan);
  const from = plans?.find((p) => p.key === current?.plan);
  const changeKind = current ? planChangeKind(current, { plan, interval }) : "same";
  const preview = balance && target_ ? previewCredits(balance, target_.credits, choice) : null;
  const amountCents = Math.round(Number(amount) * 100);

  const fieldsValid =
    kind === "change_plan"
      ? changeKind !== "same" && (preview ? preview.ok : creditsMode === "none")
      : kind === "refund_approval"
        ? Number.isFinite(amountCents) && amountCents >= 1 && amountCents <= 1_000_000 && note.trim().length >= 3
        : true;

  function request(reason: string) {
    const base = { userId, subscriptionId, reason, idempotencyKey: idempotencyKey.current };
    switch (kind) {
      case "cancel_period_end":
        return subscriptionAction({ ...base, kind: "cancel", when: "period_end" });
      case "cancel_now":
        return subscriptionAction({ ...base, kind: "cancel", when: "now" });
      case "change_plan":
        return subscriptionAction({
          ...base,
          kind: "change_plan",
          plan,
          interval,
          proration,
          creditsAction: typeof choice === "object" ? { adjust: choice.adjust } : choice,
        });
      case "clear_dispute":
        return subscriptionAction({ ...base, kind: "clear_dispute", status: resolution });
      case "refund_approval":
        return subscriptionAction({ ...base, kind: "refund_approval", amountCents, note: note.trim() });
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant={def.tone === "danger" ? "danger" : "outline"}
        onClick={() => {
          setError(null);
          setDone(null);
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        {def.label}
      </Button>
      {done ? (
        <span role="status" className="text-muted-foreground max-w-80 text-xs">
          {done}
        </span>
      ) : null}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={def.title}
        target={target}
        effect={def.effect}
        tone={def.tone}
        confirmLabel={def.label}
        confirmPhrase={kind === "cancel_now" ? "cancel now" : undefined}
        reasonMinLength={REASON_MIN}
        fieldsValid={fieldsValid}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () => request(reason),
            (value) => {
              setOpen(false);
              setDone(value.message);
            }
          )
        }
      >
        {kind === "change_plan" ? (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-plan`}>New plan</Label>
                <select id={`${id}-plan`} value={plan} disabled={pending} onChange={(e) => setPlan(e.target.value as PaidPlan)} className={fieldClass}>
                  {PAID_PLANS.map((p) => (
                    <option key={p} value={p}>
                      {PLAN_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-interval`}>Billing period</Label>
                <select
                  id={`${id}-interval`}
                  value={interval}
                  disabled={pending}
                  onChange={(e) => setBillingInterval(e.target.value as BillingInterval)}
                  className={fieldClass}
                >
                  <option value="month">Monthly</option>
                  <option value="year">Yearly</option>
                </select>
              </div>
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-sm font-medium">Billing of the change</legend>
              {PRORATIONS.map((p) => (
                <label key={p} className="flex items-start gap-2 text-sm">
                  <input type="radio" name={`${id}-proration`} value={p} checked={proration === p} disabled={pending} onChange={() => setProration(p)} className="mt-1" />
                  <span>
                    {PRORATION_LABELS[p].label}
                    <span className="text-muted-foreground block text-xs">{PRORATION_LABELS[p].effect}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-sm font-medium">Credits</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${id}-credits`} checked={creditsMode === "none"} disabled={pending} onChange={() => setCreditsMode("none")} />
                Leave the balance as it is
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${id}-credits`} checked={creditsMode === "set_to_plan"} disabled={pending} onChange={() => setCreditsMode("set_to_plan")} />
                Set the plan balance to the new plan&apos;s allowance{target_ ? ` (${fmt(target_.credits)})` : ""}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${id}-credits`} checked={creditsMode === "adjust"} disabled={pending} onChange={() => setCreditsMode("adjust")} />
                Add or remove credits
              </label>
              {creditsMode === "adjust" ? (
                <div className="flex flex-col gap-1 ps-6">
                  <Label htmlFor={`${id}-adjust`} className="sr-only">
                    Credits to add (negative to remove)
                  </Label>
                  <Input
                    id={`${id}-adjust`}
                    inputMode="numeric"
                    value={adjust}
                    disabled={pending}
                    onChange={(e) => setAdjust(e.target.value)}
                    placeholder="e.g. 200 or -200"
                    aria-describedby={`${id}-adjust-hint`}
                  />
                  <p id={`${id}-adjust-hint`} className="text-muted-foreground text-xs">
                    At most {fmt(PLAN_CHANGE_MAX_ADJUST)} either way. Larger changes are credit adjustments, which need a second person&apos;s approval.
                  </p>
                </div>
              ) : null}
            </fieldset>
            <div role="status" aria-live="polite" className="bg-muted/50 rounded-md p-3 text-sm">
              {changeKind === "same" ? (
                <p>This is already the plan. Choose another plan or billing period.</p>
              ) : (
                <>
                  <p>
                    {changeKind === "upgrade" ? "Upgrade" : "Downgrade or shorter period"}: {PLAN_LABELS[current?.plan ?? ""] ?? current?.plan}{" "}
                    ({current?.interval === "year" ? "yearly" : "monthly"}) → {PLAN_LABELS[plan]} ({interval === "year" ? "yearly" : "monthly"}).
                    {from && target_ && from.members !== target_.members
                      ? ` Collaborator limit ${from.members} → ${target_.members}.`
                      : ""}
                  </p>
                  {preview ? (
                    preview.ok ? (
                      <p>
                        Credits after: plan {fmt(preview.planBalance)}, top-up {fmt(preview.topupBalance)}
                        {preview.delta === 0 ? " (unchanged)." : ` (${preview.delta > 0 ? "+" : "−"}${fmt(Math.abs(preview.delta))}).`}
                      </p>
                    ) : (
                      <p className="text-danger">{preview.message}</p>
                    )
                  ) : (
                    <p>This person has no credit account yet: credits are left as they are.</p>
                  )}
                </>
              )}
            </div>
          </div>
        ) : null}

        {kind === "clear_dispute" ? (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-sm font-medium">How did the dispute end?</legend>
            {DISPUTE_RESOLUTIONS.map((s) => (
              <label key={s} className="flex items-start gap-2 text-sm">
                <input type="radio" name={`${id}-resolution`} checked={resolution === s} disabled={pending} onChange={() => setResolution(s)} className="mt-1" />
                <span>
                  {SUBSCRIPTION_STATUS_LABELS[s]}
                  <span className="text-muted-foreground block text-xs">
                    {s === "ACTIVE"
                      ? "Won or withdrawn and the subscription still runs: the plan comes back."
                      : s === "CANCELED"
                        ? "The subscription was cancelled: the account is on Free."
                        : "The subscription ran out: the account is on Free."}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        {kind === "refund_approval" ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-amount`}>Amount (USD)</Label>
              <Input id={`${id}-amount`} inputMode="decimal" value={amount} disabled={pending} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 4.99" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-note`}>Note</Label>
              <textarea
                id={`${id}-note`}
                value={note}
                rows={3}
                maxLength={1000}
                disabled={pending}
                onChange={(e) => setNote(e.target.value)}
                className={fieldClass}
                placeholder="e.g. first purchase, 3 % of credits used, asked on day 4"
                aria-describedby={`${id}-note-hint`}
              />
              <p id={`${id}-note-hint`} className="text-muted-foreground text-xs">
                Kept in Klecx&apos;s audit log with the approval.
              </p>
            </div>
          </div>
        ) : null}
      </ConfirmDialog>
      {dialog}
    </span>
  );
}
