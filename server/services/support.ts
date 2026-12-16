import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import {
  authorize,
  hasPermission,
  Refused,
  type Actor,
} from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { KLECX_USER_ID } from "@/server/services/people";
import {
  klecxSetTicketStatusSchema,
  klecxSupportTicketSchema,
  klecxSupportTicketsSchema,
  TICKET_STATUSES,
  type KlecxSetTicketStatus,
  type KlecxSupportTicket,
  type KlecxSupportTickets,
  type TicketStatus,
} from "@/lib/schemas/klecx/support";

/**
 * Support (guide Step 4.5, Klecx `ADMIN_CONSOLE.md` §11): the inbox, one
 * ticket, its status, and internal notes on it.
 *
 * - Tickets live in Klecx; every read asks Klecx's admin API (`support.read`)
 *   at the moment the page opens, and nothing is copied here. The message is
 *   what the person wrote to support (guide A4); the email they typed comes
 *   only with `users.pii` (Klecx masks it otherwise).
 * - Changing the status (`support.manage`) goes to Klecx, which audits it and
 *   shows it to the person in Settings → Support; the Klecx client writes this
 *   app's audit row (`support_ticket.status_changed`).
 * - Notes on a ticket (`ticket_notes`) are this database's only: staff text,
 *   never sent to Klecx. Read with `support.read` or `support.manage`, written
 *   with `support.manage`, edited only by their author; the audit log records
 *   the note id, never the text.
 *
 * Replies to the person still go by email from the support mailbox.
 */

export const TICKET_NOTE_MAX = 5000;
export const INBOX_PAGE = 50;

/** Klecx ticket ids are UUIDs (v7); tests and the fake use other opaque ids. */
export const TICKET_ID = /^[A-Za-z0-9_-]{1,100}$/;

function checkTicketId(ticketId: string) {
  if (!TICKET_ID.test(ticketId))
    throw new Refused("not_found", "Unknown support ticket.");
}

export function isTicketStatus(s: unknown): s is TicketStatus {
  return typeof s === "string" && (TICKET_STATUSES as readonly string[]).includes(s);
}

const ticketPath = (ticketId: string) =>
  `/api/v1/admin/support-tickets/${encodeURIComponent(ticketId)}`;

export type InboxQuery = {
  status?: TicketStatus;
  topic?: string;
  userId?: string;
  order?: "oldest" | "newest";
  cursor?: string;
};

export async function listSupportTickets(
  actor: Actor,
  query: InboxQuery = {}
): Promise<KlecxSupportTickets> {
  await authorize(actor, "support.read", { action: "support_ticket.listed" });
  const params = new URLSearchParams();
  if (query.status && isTicketStatus(query.status)) params.set("status", query.status);
  const topic = query.topic?.trim().slice(0, 100);
  if (topic) params.set("topic", topic);
  if (query.userId) {
    if (!KLECX_USER_ID.test(query.userId))
      throw new Refused("not_found", "Unknown person.");
    params.set("userId", query.userId);
  }
  if (query.order === "newest") params.set("order", "newest");
  if (query.cursor && TICKET_ID.test(query.cursor)) params.set("cursor", query.cursor);
  params.set("limit", String(INBOX_PAGE));
  const klecx = await klecxFor(actor);
  return klecx.get(
    `/api/v1/admin/support-tickets?${params.toString()}`,
    klecxSupportTicketsSchema
  );
}

export async function getSupportTicket(
  actor: Actor,
  ticketId: string
): Promise<KlecxSupportTicket> {
  await authorize(actor, "support.read", {
    action: "support_ticket.viewed",
    targetType: "support_ticket",
    targetId: ticketId,
  });
  checkTicketId(ticketId);
  const klecx = await klecxFor(actor);
  return klecx.get(ticketPath(ticketId), klecxSupportTicketSchema);
}

export async function setSupportTicketStatus(
  actor: Actor,
  ticketId: string,
  input: { status: string; idempotencyKey?: string }
): Promise<KlecxSetTicketStatus> {
  const action = "support_ticket.status_changed";
  await authorize(actor, "support.manage", {
    action,
    targetType: "support_ticket",
    targetId: ticketId,
  });
  checkTicketId(ticketId);
  if (!isTicketStatus(input.status))
    throw new Refused("invalid", "Choose Open, In progress, Resolved or Closed.");
  const klecx = await klecxFor(actor);
  return klecx.patch(
    ticketPath(ticketId),
    { status: input.status },
    klecxSetTicketStatusSchema,
    {
      idempotencyKey: input.idempotencyKey?.trim() || randomUUID(),
      audit: { action, targetType: "support_ticket", targetId: ticketId },
    }
  );
}

// ── Notes on a ticket (this database only) ─────────────────────────────────

export type TicketNoteView = {
  id: string;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  author: { id: string; name: string };
  mine: boolean;
};

export function canReadTicketNotes(actor: Actor): boolean {
  return (
    hasPermission(actor.access, "support.read") ||
    hasPermission(actor.access, "support.manage")
  );
}

/** The ticket's notes, oldest first (a conversation); null when the viewer may not read them. */
export async function listTicketNotes(
  actor: Actor,
  ticketId: string
): Promise<TicketNoteView[] | null> {
  if (!canReadTicketNotes(actor) || !TICKET_ID.test(ticketId)) return null;
  const rows = await db.ticketNote.findMany({
    where: { ticketId },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: { admin: { select: { id: true, name: true, email: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt,
    editedAt: r.editedAt,
    author: { id: r.admin.id, name: r.admin.name || r.admin.email },
    mine: r.adminId === actor.id,
  }));
}

function cleanBody(body: string): string {
  const text = body.trim();
  if (!text) throw new Refused("invalid", "Write the note first.");
  if (text.length > TICKET_NOTE_MAX)
    throw new Refused("invalid", `A note is at most ${TICKET_NOTE_MAX} characters.`);
  return text;
}

/**
 * Adds a note to a ticket. The ticket is read from Klecx first, so a note is
 * only ever attached to a ticket that exists, with the person's id (kept so
 * the notes can be erased with the account).
 */
export async function addTicketNote(
  actor: Actor,
  ticketId: string,
  body: string
): Promise<{ id: string }> {
  const action = "ticket_note.created";
  await authorize(actor, "support.manage", {
    action,
    targetType: "support_ticket",
    targetId: ticketId,
  });
  checkTicketId(ticketId);
  const text = cleanBody(body);
  if (!hasPermission(actor.access, "support.read"))
    throw new Refused("forbidden", "Reading tickets needs support.read.");
  const ticket = await getSupportTicket(actor, ticketId);
  return db.$transaction(async (tx) => {
    const note = await tx.ticketNote.create({
      data: { ticketId, klecxUserId: ticket.userId, adminId: actor.id, body: text },
      select: { id: true },
    });
    await audit(
      {
        adminId: actor.id,
        action,
        permission: "support.manage",
        targetType: "support_ticket",
        targetId: ticketId,
        metadata: { noteId: note.id },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
    return note;
  });
}

export async function editTicketNote(
  actor: Actor,
  noteId: string,
  body: string
): Promise<void> {
  const action = "ticket_note.edited";
  await authorize(actor, "support.manage", {
    action,
    targetType: "ticket_note",
    targetId: noteId,
  });
  const text = cleanBody(body);
  const note = await db.ticketNote.findUnique({
    where: { id: noteId },
    select: { adminId: true, ticketId: true },
  });
  if (!note) throw new Refused("not_found", "This note doesn't exist.");
  if (note.adminId !== actor.id)
    throw new Refused("forbidden", "Only the author can edit a note.");
  await db.$transaction(async (tx) => {
    await tx.ticketNote.update({
      where: { id: noteId },
      data: { body: text, editedAt: new Date() },
    });
    await audit(
      {
        adminId: actor.id,
        action,
        permission: "support.manage",
        targetType: "support_ticket",
        targetId: note.ticketId,
        metadata: { noteId },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}
