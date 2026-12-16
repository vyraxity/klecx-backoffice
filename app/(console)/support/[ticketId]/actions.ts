"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  addTicketNote,
  editTicketNote,
  setSupportTicketStatus,
} from "@/server/services/support";

/** Step 4.5: set a ticket's status in Klecx (`support.manage`); the person sees it in Settings → Support. */
export async function setTicketStatusAction(
  ticketId: string,
  input: { status: string; idempotencyKey: string }
) {
  return runAdminAction((actor) => setSupportTicketStatus(actor, ticketId, input));
}

/** Internal note on a ticket (`support.manage`); kept here, never sent to Klecx. */
export async function addTicketNoteAction(ticketId: string, body: string) {
  return runAdminAction((actor) => addTicketNote(actor, ticketId, body));
}

/** Edit one's own ticket note (`support.manage`). */
export async function editTicketNoteAction(noteId: string, body: string) {
  return runAdminAction((actor) => editTicketNote(actor, noteId, body));
}
