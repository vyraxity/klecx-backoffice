import type { StatusTone } from "@/components/shared/status-badge";
import { PLAN_LABELS, SUBSCRIPTION_STATUS_LABELS } from "@/lib/schemas/klecx/subscriptions";
import { BILLING_EVENT_REASON_LABELS, BILLING_EVENT_STATUS_LABELS } from "@/lib/schemas/klecx/billing-events";

/** Step 5.1: how a subscription status shows (label and badge tone). */
export function subscriptionStatusView(status: string): { label: string; tone: StatusTone } {
  const tone: StatusTone =
    status === "ACTIVE" || status === "TRIALING"
      ? "success"
      : status === "DISPUTED"
        ? "danger"
        : status === "PAST_DUE" || status === "PAUSED"
          ? "warning"
          : "neutral";
  return { label: SUBSCRIPTION_STATUS_LABELS[status] ?? status, tone };
}

export const planLabel = (plan: string) => PLAN_LABELS[plan] ?? plan;
export const intervalLabel = (interval: string) => (interval === "year" ? "Yearly" : "Monthly");

/** Klecx's refund rules (`server/billing/refunds.ts` there), in words. */
export const REFUND_RULE_LABELS: Record<string, string> = {
  first_purchase_14d: "First purchase (14 days)",
  renewal_7d: "Renewal (7 days)",
  error: "Likely duplicate charge",
};

/** Cents → "$4.99". */
export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Step 5.3: how a billing event's status shows. */
export function billingEventStatusView(e: { status: string; needsAttention: boolean }): { label: string; tone: StatusTone } {
  const label = BILLING_EVENT_STATUS_LABELS[e.status as keyof typeof BILLING_EVENT_STATUS_LABELS] ?? e.status;
  const tone: StatusTone =
    e.status === "PROCESSED" ? "success" : e.needsAttention ? "danger" : e.status === "IGNORED" ? "neutral" : "warning";
  return { label: e.needsAttention && e.status === "RECEIVED" ? "Stuck" : label, tone };
}

/** Step 5.3: an ignore reason in words (the code itself when Klecx adds one we don't know). */
export const billingEventReasonLabel = (reason: string | null) =>
  reason ? (BILLING_EVENT_REASON_LABELS[reason]?.label ?? reason) : null;

/** Step 5.3: the event page of one billing event. */
export const billingEventPath = (eventId: string) => `/billing/events/${encodeURIComponent(eventId)}`;
