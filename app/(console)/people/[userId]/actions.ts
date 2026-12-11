"use server";

import { runAdminAction } from "@/server/authz/actions";
import { addUserNote, editUserNote } from "@/server/services/user-notes";
import { requestIpReveal } from "@/server/services/people";

/** Internal note about a person (`support.manage`); never sent to Klecx. */
export async function addNoteAction(userId: string, body: string) {
  return runAdminAction((actor) => addUserNote(actor, userId, body));
}

/** Edit one's own note (`support.manage`). */
export async function editNoteAction(noteId: string, body: string) {
  return runAdminAction((actor) => editUserNote(actor, noteId, body));
}

/** Ask the Owner or an Admin to approve showing this person's sign-in IPs for 1 hour (`users.ip.request`). */
export async function requestIpRevealAction(userId: string, reason: string) {
  return runAdminAction((actor) => requestIpReveal(actor, userId, reason));
}
