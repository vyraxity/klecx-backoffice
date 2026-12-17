import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { db } from "@/server/db/client";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import { PLAN_LABELS, SUBSCRIPTION_STATUS_LABELS } from "@/lib/schemas/klecx/subscriptions";
import {
  DRIFT_REASON_LABELS,
  klecxBillingDriftListSchema,
  klecxDismissBillingDriftSchema,
  klecxResyncBillingDriftSchema,
  type DriftState,
  type KlecxBillingDriftList,
} from "@/lib/schemas/klecx/billing-drifts";

/**
 * Subscriptions out of step with Creem (guide Step 5.5, `ADMIN_CONSOLE.md`
 * §23). Klecx's daily `reconcile-billing` finds them; Billing → **Drift**
 * lists them (`billing.read`) and re-syncs or dismisses one
 * (`billing.manage`, a reason, an idempotency key; the Klecx client writes
 * this app's audit row with Klecx's result).
 *
 * **Re-sync** makes Klecx read the subscription from Creem and apply the
 * webhook its status matches. It never grants credits: a missed payment is a
 * credit adjustment (Step 5.2).
 */

const DRIFT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused("invalid", `Give a reason between ${REASON_MIN} and ${REASON_MAX} characters.`);
  return r;
}

export type BillingDriftList = Omit<KlecxBillingDriftList, "items"> & {
  items: (KlecxBillingDriftList["items"][number] & { resolvedByName: string | null })[];
};

/**
 * Billing → Drift (`billing.read`): open drifts newest first, or resolved
 * ones; who resolved one is named from this database.
 */
export async function listBillingDrifts(
  actor: Actor,
  query: { state?: DriftState; cursor?: string } = {}
): Promise<BillingDriftList> {
  await authorize(actor, "billing.read", { action: "billing_drift.listed" });
  const qs = new URLSearchParams({ state: query.state === "resolved" ? "resolved" : "open" });
  if (query.cursor && DRIFT_ID.test(query.cursor)) qs.set("cursor", query.cursor);
  const klecx = await klecxFor(actor);
  const res = await klecx.get(`/api/v1/admin/billing-drifts?${qs}`, klecxBillingDriftListSchema);
  const adminIds = [...new Set(res.items.map((i) => i.resolvedByAdminId).filter((id): id is string => Boolean(id)))];
  const staff = adminIds.length
    ? await db.admin.findMany({ where: { id: { in: adminIds } }, select: { id: true, name: true, email: true } })
    : [];
  const byId = new Map(staff.map((a) => [a.id, a.name || a.email]));
  return {
    ...res,
    items: res.items.map((i) => ({ ...i, resolvedByName: i.resolvedByAdminId ? (byId.get(i.resolvedByAdminId) ?? null) : null })),
  };
}

export type BillingDriftActionRequest = {
  kind: "resync" | "dismiss";
  driftId: string;
  /** The person, for this app's audit row (`target_type = user`). */
  userId: string;
  reason: string;
  idempotencyKey?: string;
};

const statusLabel = (s: string | null | undefined) => (s ? (SUBSCRIPTION_STATUS_LABELS[s] ?? s) : "—");
const planLabel = (p: string) => PLAN_LABELS[p] ?? p;
const reasonLabel = (r: string) => DRIFT_REASON_LABELS[r]?.label.toLowerCase() ?? r;

/** One entry point for the Drift page's buttons (one server action). */
export async function runBillingDriftAction(actor: Actor, req: BillingDriftActionRequest): Promise<{ message: string }> {
  const auditAction = req.kind === "resync" ? "billing_drift.resynced" : "billing_drift.dismissed";
  await authorize(actor, "billing.manage", { action: auditAction, targetType: "user", targetId: req.userId });
  if (!DRIFT_ID.test(req.driftId)) throw new Refused("not_found", "Unknown drift.");
  if (!KLECX_USER_ID.test(req.userId)) throw new Refused("not_found", "Unknown person.");
  if (req.kind !== "resync" && req.kind !== "dismiss") throw new Refused("invalid", "Unknown action.");
  const reason = cleanReason(req.reason);
  const klecx = await klecxFor(actor);
  const path = `/api/v1/admin/billing-drifts/${encodeURIComponent(req.driftId)}/${req.kind}`;
  const options = {
    idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
    reason,
    audit: { action: auditAction, targetType: "user", targetId: req.userId, metadata: { driftId: req.driftId } },
  };

  if (req.kind === "dismiss") {
    await klecx.post(path, { reason }, klecxDismissBillingDriftSchema, options);
    return { message: "Dismissed. Nothing was changed in Klecx or Creem." };
  }

  const r = await klecx.post(path, undefined, klecxResyncBillingDriftSchema, options);
  const after = r.after;
  const now = after
    ? `${statusLabel(after.status)}, ${planLabel(after.plan)} (${after.interval === "year" ? "yearly" : "monthly"})${after.cancelAtPeriodEnd ? ", ends at the period end" : ""}`
    : "unknown";
  if (!r.resolved) {
    return {
      message: `Re-synced, but it still differs from Creem (${r.remainingReasons.map(reasonLabel).join(", ")}). Now: ${now}. Check Creem.`,
    };
  }
  return {
    message: `Re-synced from Creem: the subscription is now ${now}. No credits were added; if a payment was missed, adjust the credits.`,
  };
}
