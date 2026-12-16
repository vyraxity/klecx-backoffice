import { z } from "zod";

/**
 * Step 4.5 — support tickets. Mirrors Klecx's allow-list DTOs in
 * `lib/schemas/admin/responses.ts` (`adminSupportTicketsDto`,
 * `adminSupportTicketDto`, `adminSetTicketStatusDto`). A ticket's message is
 * what the person wrote **to support** (guide A4, `support.read`).
 */
export const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

/** The support form's topics (Klecx `components/settings/support/my-tickets-card.tsx`); others show as typed. */
export const TICKET_TOPICS = ["general", "billing", "account", "bug", "feature", "other"] as const;
export const TICKET_TOPIC_LABELS: Record<string, string> = {
  general: "General",
  billing: "Billing",
  account: "Account",
  bug: "Bug",
  feature: "Feature request",
  other: "Other",
};

const status = z.enum(TICKET_STATUSES);

export const klecxSupportTicketListItemSchema = z.object({
  id: z.string(),
  topic: z.string(),
  status,
  createdAt: z.string(),
  userId: z.string().nullable(),
  email: z.string(),
  emailMasked: z.boolean(),
  screenshotCount: z.number(),
});

export const klecxSupportTicketsSchema = z.object({
  items: z.array(klecxSupportTicketListItemSchema),
  nextCursor: z.string().nullable(),
  counts: z.record(status, z.number()),
});

export const klecxSupportTicketSchema = klecxSupportTicketListItemSchema
  .omit({ screenshotCount: true })
  .extend({
    message: z.string(),
    diagnostics: z
      .object({
        appVersion: z.string().nullable(),
        build: z.string().nullable(),
        clientTimestamp: z.string().nullable(),
        userAgent: z.string().nullable(),
        language: z.string().nullable(),
        screen: z.string().nullable(),
        timeZone: z.string().nullable(),
        hasActiveSession: z.boolean().nullable(),
      })
      .nullable(),
    screenshots: z.array(
      z.object({
        id: z.string(),
        mime: z.string(),
        bytes: z.number(),
        width: z.number().nullable(),
        height: z.number().nullable(),
        url: z.string().nullable(),
      })
    ),
    screenshotLinksExpireAt: z.string().nullable(),
    screenshotsDeleteAfter: z.string(),
    person: z
      .object({
        id: z.string(),
        deleted: z.boolean(),
        suspended: z.boolean(),
        effectivePlan: z.string(),
        subscription: z
          .object({
            plan: z.string(),
            status: z.string(),
            cancelAtPeriodEnd: z.boolean(),
            currentPeriodEnd: z.string().nullable(),
          })
          .nullable(),
      })
      .nullable(),
    refund: z
      .object({
        eligible: z.boolean(),
        rule: z.enum(["first_purchase_14d", "renewal_7d", "error"]).nullable(),
        creditsUsedPct: z.number().nullable(),
        daysSincePayment: z.number().nullable(),
        paymentNumber: z.number(),
        previousRefunds: z.number(),
        paidAt: z.string().nullable(),
      })
      .nullable(),
  });

export const klecxSetTicketStatusSchema = z.object({
  id: z.string(),
  status,
  previousStatus: status,
  changed: z.boolean(),
});

export type KlecxSupportTicketListItem = z.infer<typeof klecxSupportTicketListItemSchema>;
export type KlecxSupportTickets = z.infer<typeof klecxSupportTicketsSchema>;
export type KlecxSupportTicket = z.infer<typeof klecxSupportTicketSchema>;
export type KlecxSetTicketStatus = z.infer<typeof klecxSetTicketStatusSchema>;
