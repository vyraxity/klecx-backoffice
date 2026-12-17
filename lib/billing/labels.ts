import type { StatusTone } from "@/components/shared/status-badge";
import { PLAN_LABELS, SUBSCRIPTION_STATUS_LABELS } from "@/lib/schemas/klecx/subscriptions";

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
