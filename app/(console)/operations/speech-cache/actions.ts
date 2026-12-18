"use server";

import { runAdminAction } from "@/server/authz/actions";
import {
  deleteSpeechCacheEntry,
  type DeleteSpeechCacheRequest,
} from "@/server/services/speech-cache";

/**
 * Step 6.5: Operations → Read-aloud cache (`speech.manage`).
 * Checks `speech.manage`, validates key and reason, and calls Klecx through
 * `klecxFor(actor)` with an idempotency key and audit logging on both sides.
 */
export async function deleteSpeechCacheAction(req: DeleteSpeechCacheRequest) {
  return runAdminAction((actor) => deleteSpeechCacheEntry(actor, req));
}
