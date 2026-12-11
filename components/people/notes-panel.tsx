import { DateTime } from "@/components/shared";
import type { UserNoteView } from "@/server/services/user-notes";
import { AddNoteForm, EditNote } from "@/components/people/note-forms";

/**
 * Internal notes about the person (guide Step 4.1), on every tab. Written by
 * staff, kept in the backoffice only, never sent to Klecx.
 */
export function NotesPanel({
  userId,
  notes,
  canWrite,
}: {
  userId: string;
  notes: UserNoteView[];
  canWrite: boolean;
}) {
  return (
    <aside
      aria-labelledby="notes-heading"
      className="bg-card h-fit rounded-lg border p-4"
    >
      <h2 id="notes-heading" className="mb-1 font-medium">
        Internal notes
      </h2>
      <p className="text-muted-foreground mb-3 text-xs">
        Only staff see these. They are never sent to Klecx or to the person.
      </p>
      {canWrite ? <AddNoteForm userId={userId} /> : null}
      {notes.length === 0 ? (
        <p className="text-muted-foreground mt-3 text-sm">No notes yet.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="border-t pt-3 text-sm">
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
                <EditNote noteId={n.id} body={n.body} />
              ) : (
                <p className="break-words whitespace-pre-wrap">{n.body}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
