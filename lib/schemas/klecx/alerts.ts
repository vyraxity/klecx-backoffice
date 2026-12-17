import { z } from "zod";

/**
 * Step 6.3 — the alerts inbox. Mirrors Klecx's allow-list DTOs in
 * `lib/schemas/admin/responses.ts` (`adminAlertInboxDto`,
 * `adminAcknowledgeAlertDto`, `adminSnoozeAlertDto`, `adminAlertRunDto`).
 */

const iso = z.string();
const alertValues = z.record(z.string(), z.union([z.string(), z.number()]));

export const ALERT_STATES = ["open", "acknowledged", "snoozed", "cleared"] as const;
export type AlertState = (typeof ALERT_STATES)[number];

export const ALERT_STATE_LABELS: Record<AlertState, string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  snoozed: "Snoozed",
  cleared: "Cleared",
};

export const klecxAlertSchema = z.object({
  id: z.string(),
  key: z.string(),
  kind: z.string(),
  severity: z.string(),
  values: alertValues,
  state: z.enum(ALERT_STATES),
  firstSeenAt: iso,
  lastSeenAt: iso,
  lastSentAt: iso.nullable(),
  occurrences: z.number(),
  clearedAt: iso.nullable(),
  acknowledgedAt: iso.nullable(),
  acknowledgedByAdminId: z.string().nullable(),
  ackNote: z.string().nullable(),
  snoozedUntil: iso.nullable(),
  snoozedByAdminId: z.string().nullable(),
  snoozeReason: z.string().nullable(),
});

export const klecxAlertInboxSchema = z.object({
  items: z.array(klecxAlertSchema),
  nextCursor: z.string().nullable(),
  counts: z.object({ open: z.number(), acknowledged: z.number(), snoozed: z.number(), cleared: z.number() }),
});

export const klecxAcknowledgeAlertSchema = z.object({ alert: klecxAlertSchema, changed: z.boolean() });
export const klecxSnoozeAlertSchema = z.object({ alert: klecxAlertSchema });
export const klecxAlertRunSchema = z.object({
  checkedAt: iso,
  firing: z.array(z.object({ key: z.string(), kind: z.string(), severity: z.string(), values: alertValues })),
  emailed: z.array(z.string()),
});

export type KlecxAlert = z.infer<typeof klecxAlertSchema>;
export type KlecxAlertInbox = z.infer<typeof klecxAlertInboxSchema>;
export type KlecxAlertRun = z.infer<typeof klecxAlertRunSchema>;
