import { DateTime } from "@/components/shared";
import type { TicketNoteView } from "@/server/services/support";
import { AddTicketNoteForm, EditTicketNote } from "@/components/support/ticket-note-forms";

/**
 * Step 4.5: internal notes on a ticket (`ticket_notes`). Only staff see them;
 * they are never sent to Klecx or to the person. Oldest first, like a thread.
 */
export function TicketNotesPanel({
  ticketId,
  notes,
  canWrite,
}: {
  ticketId: string;
  notes: TicketNoteView[];
  canWrite: boolean;
}) {
  return (
    <section aria-labelledby="ticket-notes-heading" className="bg-card rounded-lg border p-4">
      <h2 id="ticket-notes-heading" className="mb-1 font-medium">
        Internal notes on this ticket
      </h2>
      <p className="text-muted-foreground mb-3 text-xs">
        Only staff see these. They are never sent to Klecx or to the person.
      </p>
      {notes.length === 0 ? (
        <p className="text-muted-foreground mb-3 text-sm">No notes yet.</p>
      ) : (
        <ul className="mb-3 space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="border-b pb-3 text-sm">
              <div className="text-muted-foreground mb-1 text-xs">
                {n.author.name} · <DateTime value={n.createdAt} />
                {n.editedAt ? (
                  <>
                    {" "}
                    · edited <DateTime value={n.editedAt} />
                  </>
                ) : null}
              </div>
              {canWrite && n.mine ? (
                <EditTicketNote noteId={n.id} body={n.body} />
              ) : (
                <p className="break-words whitespace-pre-wrap">{n.body}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite ? <AddTicketNoteForm ticketId={ticketId} /> : null}
    </section>
  );
}
