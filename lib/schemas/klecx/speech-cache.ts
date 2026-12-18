import { z } from "zod";

/**
 * Step 6.5 (`ADMIN_CONSOLE.md` §17) — Klecx read-aloud cache DTO schemas and
 * display helpers. Rows hold no text and responses never include any text.
 */

export const SPEECH_CACHE_REASON_MIN = 3;
export const SPEECH_CACHE_REASON_MAX = 500;
export const SPEECH_CACHE_KEY_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export const klecxSpeechCacheItemSchema = z.object({
  key: z.string().min(1).max(128),
  voiceId: z.string().min(1).max(64),
  modelId: z.string().min(1).max(128),
  seconds: z.number().nonnegative(),
  bytes: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
  lastUsedAt: z.string().min(1),
});
export type KlecxSpeechCacheItem = z.infer<typeof klecxSpeechCacheItemSchema>;

export const klecxSpeechCacheTotalsSchema = z.object({
  entries: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
  seconds: z.number().nonnegative(),
});
export type KlecxSpeechCacheTotals = z.infer<
  typeof klecxSpeechCacheTotalsSchema
>;

export const klecxSpeechCacheListSchema = z.object({
  items: z.array(klecxSpeechCacheItemSchema),
  nextCursor: z.string().nullable(),
  totals: klecxSpeechCacheTotalsSchema,
});
export type KlecxSpeechCacheList = z.infer<typeof klecxSpeechCacheListSchema>;

export const klecxDeleteSpeechCacheSchema = z.object({
  deleted: z.literal(true),
  key: z.string().min(1).max(128),
});
export type KlecxDeleteSpeechCache = z.infer<
  typeof klecxDeleteSpeechCacheSchema
>;

/**
 * Klecx's 30 prebuilt natural voices in their 1-based customer order
 * (`lib/speech/voices.ts` in Klecx, where people see "Voice N").
 */
export const SPEECH_VOICES: readonly string[] = [
  "Zephyr",
  "Puck",
  "Charon",
  "Kore",
  "Fenrir",
  "Leda",
  "Orus",
  "Aoede",
  "Callirrhoe",
  "Autonoe",
  "Enceladus",
  "Iapetus",
  "Umbriel",
  "Algieba",
  "Despina",
  "Erinome",
  "Algenib",
  "Rasalgethi",
  "Laomedeia",
  "Achernar",
  "Alnilam",
  "Schedar",
  "Gacrux",
  "Pulcherrima",
  "Achird",
  "Zubenelgenubi",
  "Vindemiatrix",
  "Sadachbia",
  "Sadaltager",
  "Sulafat",
];

/** Customer-facing voice number (`"Voice 25"` for `Achird`), or null if custom. */
export function speechVoiceNumber(voiceId: string): number | null {
  const idx = SPEECH_VOICES.findIndex(
    (v) => v.toLowerCase() === voiceId.toLowerCase()
  );
  return idx >= 0 ? idx + 1 : null;
}

export function voiceDisplayLabel(voiceId: string): string {
  const num = speechVoiceNumber(voiceId);
  return num ? `Voice ${num} (${voiceId})` : voiceId;
}

export function formatSpeechBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0
    ? `${Math.round(value)} B`
    : `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}

export function formatSpeechDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 s";
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}
