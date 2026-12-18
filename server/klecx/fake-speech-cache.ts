import "server-only";
import {
  SPEECH_CACHE_KEY_PATTERN,
  SPEECH_VOICES,
  type KlecxSpeechCacheItem,
} from "@/lib/schemas/klecx/speech-cache";

/**
 * Step 6.5 — fake Klecx handlers for `/api/v1/admin/speech-cache` and
 * `/api/v1/admin/speech-cache/:key` (used by `server/klecx/fake.ts`).
 * Rows hold no text and answers never include text.
 */

type Result =
  | { status: number; data: unknown }
  | {
      status: number;
      error: { code: string; message: string; details?: unknown };
    };

type Handler = (ctx: {
  params: Record<string, string>;
  query: URLSearchParams;
  claims: { sub: string; reason?: string };
  idempotencyKey: string | null;
}) => Result;

export type FakeSpeechCacheEntry = KlecxSpeechCacheItem & {
  id: string;
};

const DEMO_ENTRIES: readonly FakeSpeechCacheEntry[] = [
  {
    id: "01940000-0000-7000-8000-000000000003",
    key: "c3a9f74e8120d4b6a1e5c829047df13b62e8a0194bc57d2f3e81094ca72b5d01",
    voiceId: "Achird",
    modelId: "gemini-3.8-flash-lite-tts",
    seconds: 8.4,
    bytes: 50_400,
    createdAt: "2026-12-16T10:15:00.000Z",
    lastUsedAt: "2026-12-17T08:05:00.000Z",
  },
  {
    id: "01940000-0000-7000-8000-000000000002",
    key: "9f182e7b405c3d6a8124e0b759c3f1d84a62e07c915b38d2a4f601c78e39b412",
    voiceId: "Zephyr",
    modelId: "gemini-3.8-flash-lite-tts",
    seconds: 14.2,
    bytes: 85_200,
    createdAt: "2026-12-15T14:30:00.000Z",
    lastUsedAt: "2026-12-16T19:22:00.000Z",
  },
  {
    id: "01940000-0000-7000-8000-000000000001",
    key: "4b71d0e953c28a6f104e9d3b82c75f1a6e094c28d7b13f50a82e6c94d17b03ef",
    voiceId: "Kore",
    modelId: "gemini-3.8-flash-lite-tts",
    seconds: 5.5,
    bytes: 33_000,
    createdAt: "2026-12-14T09:00:00.000Z",
    lastUsedAt: "2026-12-14T09:00:00.000Z",
  },
];

let entries = new Map<string, FakeSpeechCacheEntry>();
let deletedIdempotency = new Map<string, string>();
let seq = 10;

export function resetFakeSpeechCache() {
  entries = new Map(DEMO_ENTRIES.map((e) => [e.key, { ...e }]));
  deletedIdempotency = new Map();
  seq = 10;
}

resetFakeSpeechCache();

export function addFakeSpeechCacheEntry(
  partial: Partial<FakeSpeechCacheEntry> & { key: string }
): FakeSpeechCacheEntry {
  seq += 1;
  const now = new Date().toISOString();
  const entry: FakeSpeechCacheEntry = {
    id:
      partial.id ??
      `01940000-0000-7000-8000-${String(seq).padStart(12, "0")}`,
    key: partial.key,
    voiceId: partial.voiceId ?? "Achird",
    modelId: partial.modelId ?? "gemini-3.8-flash-lite-tts",
    seconds: partial.seconds ?? 6.0,
    bytes: partial.bytes ?? 36_000,
    createdAt: partial.createdAt ?? now,
    lastUsedAt: partial.lastUsedAt ?? now,
  };
  entries.set(entry.key, entry);
  return { ...entry };
}

export function fakeSpeechCacheEntry(
  key: string
): FakeSpeechCacheEntry | undefined {
  const row = entries.get(key);
  return row ? { ...row } : undefined;
}

function resolveVoiceFilter(raw: string): string {
  const trimmed = raw.trim();
  const match = /^voice\s+#?(\d+)$/i.exec(trimmed);
  if (match) {
    const idx = Number(match[1]) - 1;
    if (idx >= 0 && idx < SPEECH_VOICES.length) {
      return SPEECH_VOICES[idx]!;
    }
  }
  return trimmed;
}

export function fakeSpeechCacheRoutes(): Record<string, Handler> {
  return {
    "GET /api/v1/admin/speech-cache": ({ query }) => {
      const keyFilter = query.get("key")?.trim().toLowerCase() ?? "";
      const voiceRaw = query.get("voice")?.trim() ?? "";
      const voiceFilter = voiceRaw
        ? resolveVoiceFilter(voiceRaw).toLowerCase()
        : "";
      const modelFilter = query.get("model")?.trim().toLowerCase() ?? "";
      const cursor = query.get("cursor")?.trim() ?? "";
      const rawLimit = Number(query.get("limit") ?? "50");
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100)
        : 50;

      const all = Array.from(entries.values()).sort((a, b) => {
        const cmp = b.lastUsedAt.localeCompare(a.lastUsedAt);
        return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
      });

      let totalBytes = 0;
      let totalSeconds = 0;
      for (const e of all) {
        totalBytes += e.bytes;
        totalSeconds += e.seconds;
      }

      const filtered = all.filter((e) => {
        if (keyFilter) {
          const matches =
            keyFilter.length === 64
              ? e.key.toLowerCase() === keyFilter
              : e.key.toLowerCase().startsWith(keyFilter);
          if (!matches) return false;
        }
        if (voiceFilter && e.voiceId.toLowerCase() !== voiceFilter) {
          return false;
        }
        if (modelFilter && e.modelId.toLowerCase() !== modelFilter) {
          return false;
        }
        return true;
      });

      let start = 0;
      if (cursor) {
        const idx = filtered.findIndex((e) => e.id === cursor);
        if (idx === -1) {
          return {
            status: 400,
            error: {
              code: "invalid_cursor",
              message: "Unknown pagination cursor",
            },
          };
        }
        start = idx + 1;
      }

      const slice = filtered.slice(start, start + limit + 1);
      const page = slice.slice(0, limit);
      const nextCursor =
        slice.length > limit ? (page[page.length - 1]?.id ?? null) : null;

      return {
        status: 200,
        data: {
          items: page.map(
            ({ key, voiceId, modelId, seconds, bytes, createdAt, lastUsedAt }) => ({
              key,
              voiceId,
              modelId,
              seconds: Math.round(seconds * 100) / 100,
              bytes,
              createdAt,
              lastUsedAt,
            })
          ),
          nextCursor,
          totals: {
            entries: all.length,
            bytes: totalBytes,
            seconds: Math.round(totalSeconds * 100) / 100,
          },
        },
      };
    },

    "DELETE /api/v1/admin/speech-cache/:key": ({
      params,
      claims,
      idempotencyKey,
    }) => {
      const reason = claims.reason?.trim() ?? "";
      if (reason.length < 3) {
        return {
          status: 400,
          error: {
            code: "reason_required",
            message: "A reason is required (at least 3 characters)",
          },
        };
      }
      const key = (params.key ?? "").trim();
      if (!SPEECH_CACHE_KEY_PATTERN.test(key)) {
        return {
          status: 400,
          error: {
            code: "invalid_cache_key",
            message: "Invalid speech cache key",
          },
        };
      }

      const replayKey = idempotencyKey
        ? `${claims.sub}:${key}:${idempotencyKey}`
        : null;
      if (!entries.has(key)) {
        if (replayKey && deletedIdempotency.has(replayKey)) {
          return { status: 200, data: { deleted: true, key } };
        }
        return {
          status: 404,
          error: {
            code: "speech_cache_not_found",
            message: "Speech cache entry not found",
          },
        };
      }

      entries.delete(key);
      if (replayKey) deletedIdempotency.set(replayKey, key);
      return { status: 200, data: { deleted: true, key } };
    },
  };
}
