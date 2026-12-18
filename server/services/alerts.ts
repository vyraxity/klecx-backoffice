import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { db } from "@/server/db/client";
import { klecxFor, KlecxError } from "@/server/klecx/client";
import { REASON_MAX, REASON_MIN } from "@/lib/people/account-actions";
import { buildThresholdPatch } from "@/lib/alerts/thresholds";
import { getAlertKind } from "@/lib/alerts/kinds";
import {
  klecxAcknowledgeAlertSchema,
  klecxAlertInboxSchema,
  klecxAlertRunSchema,
  klecxSnoozeAlertSchema,
  type AlertState,
  type KlecxAlertInbox,
} from "@/lib/schemas/klecx/alerts";
import { klecxMonitoringThresholdsSchema, type KlecxMonitoringThresholds } from "@/lib/schemas/klecx/monitoring";
import { z } from "zod";

/**
 * Operations → **Alerts** (guide Step 6.3, `ADMIN_CONSOLE.md` §21). Klecx
 * keeps the alerts (`monitoring_alerts`) and decides their state; this app
 * lists them (`alerts.read`), acknowledges and snoozes them, runs the checks,
 * sends the test error and edits the thresholds (`alerts.manage`, a reason
 * and an idempotency key; the Klecx client writes this app's audit row).
 */

const ALERT_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_SNOOZE_HOURS = 72;
export const SNOOZE_CHOICES = [1, 4, 12, 24, 72] as const;

function cleanText(value: unknown, what: string): string {
  const r = typeof value === "string" ? value.trim() : "";
  if (r.length < REASON_MIN || r.length > REASON_MAX)
    throw new Refused("invalid", `Give ${what} between ${REASON_MIN} and ${REASON_MAX} characters.`);
  return r;
}

export type AlertInbox = Omit<KlecxAlertInbox, "items"> & {
  items: (KlecxAlertInbox["items"][number] & { acknowledgedByName: string | null; snoozedByName: string | null })[];
};

/** The inbox for one state (default open), last seen first; staff named from this database. */
export async function listAlerts(actor: Actor, query: { state?: AlertState; cursor?: string; limit?: number } = {}): Promise<AlertInbox> {
  await authorize(actor, "alerts.read", { action: "alert.listed" });
  const qs = new URLSearchParams({ state: query.state ?? "open" });
  if (query.cursor && ALERT_ID.test(query.cursor)) qs.set("cursor", query.cursor);
  if (query.limit) qs.set("limit", String(Math.min(Math.max(Math.trunc(query.limit), 1), 200)));
  const klecx = await klecxFor(actor);
  const res = await klecx.get(`/api/v1/admin/alerts?${qs}`, klecxAlertInboxSchema);
  const ids = [
    ...new Set(res.items.flatMap((i) => [i.acknowledgedByAdminId, i.snoozedByAdminId]).filter((id): id is string => Boolean(id))),
  ];
  const staff = ids.length ? await db.admin.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const byId = new Map(staff.map((a) => [a.id, a.name || a.email]));
  const name = (id: string | null) => (id ? (byId.get(id) ?? null) : null);
  return {
    ...res,
    items: res.items.map((i) => ({ ...i, acknowledgedByName: name(i.acknowledgedByAdminId), snoozedByName: name(i.snoozedByAdminId) })),
  };
}

export type AlertActionRequest =
  | { kind: "acknowledge"; alertId: string; alertKey: string; note: string; idempotencyKey?: string }
  | { kind: "snooze"; alertId: string; alertKey: string; hours: number; reason: string; idempotencyKey?: string };

const labelOf = (key: string) => getAlertKind(key)?.label ?? key;

/** Acknowledge or snooze one alert (one server action for both buttons). */
export async function runAlertAction(actor: Actor, req: AlertActionRequest): Promise<{ message: string }> {
  const auditAction = req.kind === "acknowledge" ? "alert.acknowledged" : "alert.snoozed";
  await authorize(actor, "alerts.manage", { action: auditAction, targetType: "alert", targetId: req.alertId });
  if (!ALERT_ID.test(req.alertId)) throw new Refused("not_found", "Unknown alert.");
  const klecx = await klecxFor(actor);
  const path = `/api/v1/admin/alerts/${encodeURIComponent(req.alertId)}/${req.kind}`;
  const audit = { action: auditAction, targetType: "alert", targetId: req.alertId };
  const idempotencyKey = req.idempotencyKey?.trim() || randomUUID();

  if (req.kind === "acknowledge") {
    const note = cleanText(req.note, "a note");
    const r = await klecx.post(path, { note }, klecxAcknowledgeAlertSchema, { idempotencyKey, reason: note, audit });
    return {
      message: r.changed
        ? `Acknowledged: “${labelOf(req.alertKey)}” isn't emailed again while it keeps firing. If it stops and comes back, it opens again.`
        : "It was already acknowledged.",
    };
  }

  if (req.kind !== "snooze") throw new Refused("invalid", "Unknown action.");
  if (!Number.isInteger(req.hours) || req.hours < 1 || req.hours > MAX_SNOOZE_HOURS)
    throw new Refused("invalid", `Snooze for 1 to ${MAX_SNOOZE_HOURS} hours.`);
  const reason = cleanText(req.reason, "a reason");
  const r = await klecx.post(path, { hours: req.hours, reason }, klecxSnoozeAlertSchema, {
    idempotencyKey,
    reason,
    audit: { ...audit, metadata: { hours: req.hours } },
  });
  return { message: `Snoozed until ${r.alert.snoozedUntil ?? "later"} (UTC): it isn't emailed until then.` };
}

/** “Run checks now”: Klecx evaluates every alert, records and emails what's due. */
export async function runAlertChecksNow(actor: Actor, reason: string): Promise<{ message: string }> {
  await authorize(actor, "alerts.manage", { action: "alerts.checks_run" });
  const why = cleanText(reason, "a reason");
  const klecx = await klecxFor(actor);
  const r = await klecx.post("/api/v1/admin/alerts/run", undefined, klecxAlertRunSchema, {
    idempotencyKey: randomUUID(),
    reason: why,
    audit: { action: "alerts.checks_run", metadata: {} },
  });
  const n = r.firing.length;
  return {
    message:
      n === 0
        ? "Checks ran: nothing is firing."
        : `Checks ran: ${n} alert${n === 1 ? "" : "s"} firing, ${r.emailed.length} emailed now (the others are acknowledged, snoozed or were emailed recently).`,
  };
}

/**
 * “Send a test error”: Klecx answers 500 on purpose. The request ids say what
 * to look for in Sentry and the logs.
 */
export async function sendTestError(actor: Actor, reason: string): Promise<{ message: string }> {
  await authorize(actor, "alerts.manage", { action: "alerts.test_error_sent" });
  const why = cleanText(reason, "a reason");
  const klecx = await klecxFor(actor);
  try {
    await klecx.post("/api/v1/admin/monitoring/test-error", undefined, z.unknown(), {
      idempotencyKey: randomUUID(),
      reason: why,
      audit: { action: "alerts.test_error_sent", metadata: {} },
    });
  } catch (err) {
    if (err instanceof KlecxError && err.status === 500) {
      const id = err.klecxRequestId ?? err.requestId;
      return {
        message: `Klecx answered 500 as expected. In Sentry, an issue “Monitoring test error (admin drill)” should appear within a few minutes with the request id ${id}; Klecx's logs carry the same id.`,
      };
    }
    throw err;
  }
  throw new Refused("invalid", "Klecx didn't answer with the test error. Check that Klecx is up to date.");
}

/** The thresholds in force and Klecx's defaults. */
export async function getAlertThresholds(actor: Actor): Promise<KlecxMonitoringThresholds> {
  await authorize(actor, "alerts.read", { action: "alert_thresholds.viewed" });
  const klecx = await klecxFor(actor);
  return klecx.get("/api/v1/admin/monitoring/thresholds", klecxMonitoringThresholdsSchema);
}

/** Saves the fields that changed (values as the form shows them: shares in %). */
export async function updateAlertThresholds(
  actor: Actor,
  req: { values: Record<string, unknown>; reason: string; idempotencyKey?: string }
): Promise<{ message: string; changed: string[] }> {
  await authorize(actor, "alerts.manage", { action: "alert_thresholds.updated" });
  const reason = cleanText(req.reason, "a reason");
  const klecx = await klecxFor(actor);
  const current = await klecx.get("/api/v1/admin/monitoring/thresholds", klecxMonitoringThresholdsSchema);
  let patch;
  try {
    patch = buildThresholdPatch(current.thresholds, req.values);
  } catch (err) {
    throw new Refused("invalid", err instanceof Error ? err.message : "Check the values.");
  }
  const changed = Object.keys(patch);
  if (changed.length === 0) return { message: "Nothing changed.", changed };
  await klecx.put("/api/v1/admin/monitoring/thresholds", patch, klecxMonitoringThresholdsSchema, {
    idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
    reason,
    audit: { action: "alert_thresholds.updated", metadata: { changed: changed.length } },
  });
  return { message: `Saved. The next run of the checks (hourly, or “Run checks now”) uses the new values.`, changed };
}
