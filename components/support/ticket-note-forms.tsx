"use client";

import { useState } from "react";
import {
  addTicketNoteAction,
  editTicketNoteAction,
} from "@/app/(console)/support/[ticketId]/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { useAdminAction } from "@/components/admin/use-admin-action";

const NOTE_MAX = 5000;

/** Step 4.5: add an internal note to a ticket (`support.manage`). */
export function AddTicketNoteForm({ ticketId }: { ticketId: string }) {
  const [body, setBody] = useState("");
  const { run, pending, error, dialog } = useAdminAction<{ id: string }>();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addTicketNoteAction(ticketId, body),
          () => setBody("")
        );
      }}
      className="flex flex-col gap-2"
    >
      {dialog}
      <Label htmlFor="new-ticket-note">Add a note</Label>
      <textarea
        id="new-ticket-note"
        rows={3}
        maxLength={NOTE_MAX}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="bg-background rounded-md border px-3 py-2 text-sm"
      />
      <FormError message={error} />
      <Button
        type="submit"
        size="sm"
        disabled={pending || !body.trim()}
        className="self-start"
      >
        Save note
      </Button>
    </form>
  );
}

/** Step 4.5: edit one's own ticket note. */
export function EditTicketNote({ noteId, body }: { noteId: string; body: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(body);
  const { run, pending, error, dialog } = useAdminAction<void>();
  if (!editing) {
    return (
      <div>
        <p className="break-words whitespace-pre-wrap">{body}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 h-7 px-2 text-xs"
          onClick={() => {
            setText(body);
            setEditing(true);
          }}
        >
          Edit
        </Button>
      </div>
    );
  }
  const id = `edit-ticket-note-${noteId}`;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => editTicketNoteAction(noteId, text),
          () => setEditing(false)
        );
      }}
      className="flex flex-col gap-2"
    >
      {dialog}
      <Label htmlFor={id} className="sr-only">
        Edit note
      </Label>
      <textarea
        id={id}
        rows={3}
        maxLength={NOTE_MAX}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="bg-background rounded-md border px-3 py-2 text-sm"
      />
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !text.trim()}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setEditing(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
