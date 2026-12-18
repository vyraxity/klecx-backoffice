"use client";

import { useRef, useState } from "react";
import { deleteSpeechCacheAction } from "@/app/(console)/operations/speech-cache/actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  SPEECH_CACHE_REASON_MIN,
  voiceDisplayLabel,
} from "@/lib/schemas/klecx/speech-cache";

/** Operations → Read-aloud cache: delete one cached audio clip (`speech.manage`). */
export function DeleteSpeechCacheButton({
  cacheKey,
  voiceId,
}: {
  cacheKey: string;
  voiceId: string;
}) {
  const [open, setOpen] = useState(false);
  const idempotencyKey = useRef("");
  const { run, pending, error, setError, dialog } = useAdminAction<{
    key: string;
    message: string;
  }>();

  const shortKey =
    cacheKey.length > 16 ? `${cacheKey.slice(0, 12)}…` : cacheKey;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          idempotencyKey.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete cached read-aloud clip"
        target={`${shortKey} · ${voiceDisplayLabel(voiceId)}`}
        effect="Klecx deletes the private MP3 file from storage first and then removes the cache row. The next listener who plays that passage with this voice will synthesize fresh audio."
        tone="danger"
        confirmLabel="Delete clip"
        reasonMinLength={SPEECH_CACHE_REASON_MIN}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          run(
            () =>
              deleteSpeechCacheAction({
                key: cacheKey,
                reason,
                idempotencyKey: idempotencyKey.current,
              }),
            () => setOpen(false)
          )
        }
      />
      {dialog}
    </>
  );
}
