import "server-only";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import {
  authorize,
  hasPermission,
  Refused,
  type Actor,
} from "@/server/authz/permissions";
import { KLECX_USER_ID } from "@/server/services/people";

/**
 * Internal notes about a Klecx person (guide Step 4.1): free text by staff,
 * kept in the backoffice's database only and never sent to Klecx. Writing
 * needs `support.manage`; reading needs `support.read` or `support.manage`.
 * Only the author edits a note; nobody deletes one (Step 4.4 erases them when
 * Klecx erases the account). The audit log records that a note was written or
 * edited, never its text.
 */

export const NOTE_MAX = 5000;

export type UserNoteView = {
  id: string;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  author: { id: string; name: string };
  mine: boolean;
};

export function canReadNotes(actor: Actor): boolean {
  return (
    hasPermission(actor.access, "support.read") ||
    hasPermission(actor.access, "support.manage")
  );
}

/** The person's notes, newest first; null when the viewer may not read them. */
export async function listUserNotes(
  actor: Actor,
  klecxUserId: string
): Promise<UserNoteView[] | null> {
  if (!canReadNotes(actor) || !KLECX_USER_ID.test(klecxUserId)) return null;
  const rows = await db.userNote.findMany({
    where: { klecxUserId },
    orderBy: { createdAt: "desc" },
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
  if (text.length > NOTE_MAX)
    throw new Refused("invalid", `A note is at most ${NOTE_MAX} characters.`);
  return text;
}

export async function addUserNote(
  actor: Actor,
  klecxUserId: string,
  body: string
): Promise<{ id: string }> {
  await authorize(actor, "support.manage", {
    action: "user_note.created",
    targetType: "user",
    targetId: klecxUserId,
  });
  if (!KLECX_USER_ID.test(klecxUserId))
    throw new Refused("not_found", "Unknown person.");
  const text = cleanBody(body);
  return db.$transaction(async (tx) => {
    const note = await tx.userNote.create({
      data: { klecxUserId, adminId: actor.id, body: text },
      select: { id: true },
    });
    await audit(
      {
        adminId: actor.id,
        action: "user_note.created",
        permission: "support.manage",
        targetType: "user",
        targetId: klecxUserId,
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

export async function editUserNote(
  actor: Actor,
  noteId: string,
  body: string
): Promise<void> {
  await authorize(actor, "support.manage", {
    action: "user_note.edited",
    targetType: "user_note",
    targetId: noteId,
  });
  const text = cleanBody(body);
  const note = await db.userNote.findUnique({
    where: { id: noteId },
    select: { adminId: true, klecxUserId: true },
  });
  if (!note) throw new Refused("not_found", "This note doesn't exist.");
  if (note.adminId !== actor.id)
    throw new Refused("forbidden", "Only the author can edit a note.");
  await db.$transaction(async (tx) => {
    await tx.userNote.update({
      where: { id: noteId },
      data: { body: text, editedAt: new Date() },
    });
    await audit(
      {
        adminId: actor.id,
        action: "user_note.edited",
        permission: "support.manage",
        targetType: "user",
        targetId: note.klecxUserId,
        metadata: { noteId },
        result: "ok",
        requestId: actor.requestId,
        ip: actor.ip,
      },
      tx
    );
  });
}

/**
 * Step 4.4: deletes every note about `klecxUserIds` (accounts Klecx erased),
 * audited `user_note.erased` per person with the count; `adminId` null = the
 * system (the daily job), else the admin who erased the account. Returns how
 * many notes went. Step 4.5: notes on that person's support tickets
 * (`ticket_notes`, Klecx erases the tickets with the account) go too, counted
 * in the total and as `ticketNotesDeleted` in the audit row.
 */
export async function deleteNotesOfErasedAccounts(
  klecxUserIds: readonly string[],
  by: { adminId: string | null; requestId: string; ip?: string | null }
): Promise<number> {
  if (klecxUserIds.length === 0) return 0;
  const ids = [...klecxUserIds];
  const [userCounts, ticketCounts] = await Promise.all([
    db.userNote.groupBy({
      by: ["klecxUserId"],
      where: { klecxUserId: { in: ids } },
      _count: { _all: true },
    }),
    db.ticketNote.groupBy({
      by: ["klecxUserId"],
      where: { klecxUserId: { in: ids } },
      _count: { _all: true },
    }),
  ]);
  const people = new Map<string, { notes: number; ticketNotes: number }>();
  for (const c of userCounts)
    people.set(c.klecxUserId, { notes: c._count._all, ticketNotes: 0 });
  for (const c of ticketCounts) {
    if (!c.klecxUserId) continue;
    const row = people.get(c.klecxUserId) ?? { notes: 0, ticketNotes: 0 };
    row.ticketNotes = c._count._all;
    people.set(c.klecxUserId, row);
  }
  if (people.size === 0) return 0;
  const targets = [...people.keys()];
  return db.$transaction(async (tx) => {
    const notes = await tx.userNote.deleteMany({
      where: { klecxUserId: { in: targets } },
    });
    const ticketNotes = await tx.ticketNote.deleteMany({
      where: { klecxUserId: { in: targets } },
    });
    for (const [klecxUserId, c] of people) {
      await audit(
        {
          adminId: by.adminId,
          action: "user_note.erased",
          targetType: "user",
          targetId: klecxUserId,
          metadata: { notesDeleted: c.notes, ticketNotesDeleted: c.ticketNotes },
          result: "ok",
          requestId: by.requestId,
          ip: by.ip ?? null,
        },
        tx
      );
    }
    return notes.count + ticketNotes.count;
  });
}
