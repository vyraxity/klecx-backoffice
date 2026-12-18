import "server-only";
import { randomUUID } from "node:crypto";
import { authorize, Refused, type Actor } from "@/server/authz/permissions";
import { klecxFor } from "@/server/klecx/client";
import { klecxUsageSnapshotSchema } from "@/lib/schemas/klecx/costs";
import {
  klecxDeleteSpeechCacheSchema,
  klecxSpeechCacheListSchema,
  SPEECH_CACHE_KEY_PATTERN,
  SPEECH_CACHE_REASON_MAX,
  SPEECH_CACHE_REASON_MIN,
  type KlecxSpeechCacheItem,
  type KlecxSpeechCacheTotals,
} from "@/lib/schemas/klecx/speech-cache";

/**
 * Operations → Read-aloud cache (guide Step 6.5, `ADMIN_CONSOLE.md` §17):
 * list, filter and delete shared read-aloud audio cache entries in Klecx.
 *
 * - All operations require `speech.manage`.
 * - Rows hold no text and never receive or store text.
 * - Deleting an entry requires a reason (3–500 characters) and an idempotency
 *   key; Klecx deletes the private MP3 from storage **first**, then the cache
 *   row, so the next play synthesizes fresh audio.
 * - Live totals come from `GET /api/v1/admin/speech-cache`; when the admin also
 *   holds `costs.read`, the latest daily storage snapshot (`usage_snapshot_daily`,
 *   Step 3.2) is loaded best-effort for storage share context.
 */

export type SpeechCacheSnapshotSummary = {
  day: string;
  speechCacheEntries: number;
  speechCacheBytes: number;
  speechCacheSeconds: number;
  totalBytes: number;
};

export type SpeechCachePageView = {
  items: KlecxSpeechCacheItem[];
  nextCursor: string | null;
  totals: KlecxSpeechCacheTotals;
  snapshot: SpeechCacheSnapshotSummary | null;
};

export type ListSpeechCacheQuery = {
  key?: string;
  voice?: string;
  model?: string;
  cursor?: string;
  limit?: number;
};

function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (
    r.length < SPEECH_CACHE_REASON_MIN ||
    r.length > SPEECH_CACHE_REASON_MAX
  ) {
    throw new Refused(
      "invalid",
      `Give a reason between ${SPEECH_CACHE_REASON_MIN} and ${SPEECH_CACHE_REASON_MAX} characters.`
    );
  }
  return r;
}

function cleanKey(raw: unknown): string {
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!SPEECH_CACHE_KEY_PATTERN.test(key)) {
    throw new Refused(
      "invalid",
      "Enter a valid read-aloud cache key (diagnostic ID)."
    );
  }
  return key;
}

export async function listSpeechCache(
  actor: Actor,
  query: ListSpeechCacheQuery = {}
): Promise<SpeechCachePageView> {
  await authorize(actor, "speech.manage", {
    action: "speech_cache.listed",
  });
  const klecx = await klecxFor(actor);

  const params = new URLSearchParams();
  if (query.key?.trim()) params.set("key", query.key.trim());
  if (query.voice?.trim()) params.set("voice", query.voice.trim());
  if (query.model?.trim()) params.set("model", query.model.trim());
  if (query.cursor?.trim()) params.set("cursor", query.cursor.trim());
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();
  const path = qs
    ? `/api/v1/admin/speech-cache?${qs}`
    : "/api/v1/admin/speech-cache";

  const snapshotPromise = actor.access.permissions.has("costs.read")
    ? klecx
        .get("/api/v1/admin/usage/snapshot", klecxUsageSnapshotSchema)
        .then((res): SpeechCacheSnapshotSummary | null => {
          const latest = res.latest;
          if (!latest || !latest.captured || !latest.storage) return null;
          return {
            day: latest.day,
            speechCacheEntries: latest.storage.speechCacheEntries,
            speechCacheBytes: latest.storage.speechCacheBytes,
            speechCacheSeconds: latest.storage.speechCacheSeconds,
            totalBytes: latest.storage.totalBytes,
          };
        })
        .catch(() => null)
    : Promise.resolve(null);

  const [list, snapshot] = await Promise.all([
    klecx.get(path, klecxSpeechCacheListSchema),
    snapshotPromise,
  ]);

  return {
    items: list.items,
    nextCursor: list.nextCursor,
    totals: list.totals,
    snapshot,
  };
}

export type DeleteSpeechCacheRequest = {
  key: string;
  reason: string;
  idempotencyKey?: string;
};

export async function deleteSpeechCacheEntry(
  actor: Actor,
  req: DeleteSpeechCacheRequest
): Promise<{ key: string; message: string }> {
  const rawKey = typeof req.key === "string" ? req.key.trim() : "";
  await authorize(actor, "speech.manage", {
    action: "speech_cache.deleted",
    targetType: "speech_cache",
    targetId: rawKey.slice(0, 128) || null,
  });
  const key = cleanKey(req.key);
  const reason = cleanReason(req.reason);

  const klecx = await klecxFor(actor);
  const removed = await klecx.delete(
    `/api/v1/admin/speech-cache/${encodeURIComponent(key)}`,
    klecxDeleteSpeechCacheSchema,
    {
      idempotencyKey: req.idempotencyKey?.trim() || randomUUID(),
      reason,
      audit: {
        action: "speech_cache.deleted",
        targetType: "speech_cache",
        targetId: key,
      },
    }
  );

  return {
    key: removed.key,
    message: `Deleted cache entry ${removed.key.slice(0, 12)}…. The next play will synthesize fresh audio.`,
  };
}
