import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  actorFromSession,
  requirePermission,
} from "@/server/authz/permissions";
import { klecxResult } from "@/server/klecx/page-result";
import { listSpeechCache } from "@/server/services/speech-cache";
import { SPEECH_CACHE_PATH } from "@/lib/routes/operations";
import {
  formatSpeechBytes,
  formatSpeechDuration,
  SPEECH_VOICES,
  voiceDisplayLabel,
} from "@/lib/schemas/klecx/speech-cache";
import { DateTime, EmptyState, ErrorState, PageHeader } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DeleteSpeechCacheButton } from "@/components/operations/delete-speech-cache-button";
import { CopyCacheKeyButton } from "@/components/operations/copy-cache-key-button";

export const metadata: Metadata = { title: "Read-aloud cache" };

function firstParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ?? "";
}

function buildFilterHref(filters: {
  key?: string;
  voice?: string;
  model?: string;
  cursor?: string;
}): string {
  const params = new URLSearchParams();
  if (filters.key) params.set("key", filters.key);
  if (filters.voice) params.set("voice", filters.voice);
  if (filters.model) params.set("model", filters.model);
  if (filters.cursor) params.set("cursor", filters.cursor);
  const qs = params.toString();
  return qs ? `${SPEECH_CACHE_PATH}?${qs}` : SPEECH_CACHE_PATH;
}

/**
 * Operations → Read-aloud cache (guide Step 6.5, `ADMIN_CONSOLE.md` §17,
 * `speech.manage`): view live totals and daily storage snapshot context, search
 * cached natural-voice clips by diagnostic ID (`key`), voice or model, and
 * delete broken or mispronounced entries with a required reason so the next
 * play regenerates them. Rows never hold or return text.
 */
export default async function SpeechCachePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { admin, access } = await requirePermission("speech.manage");
  const actor = await actorFromSession(admin, await headers());
  const params = await searchParams;

  const keyFilter = firstParam(params.key);
  const voiceFilter = firstParam(params.voice);
  const modelFilter = firstParam(params.model);
  const cursor = firstParam(params.cursor);
  const hasFilters = Boolean(keyFilter || voiceFilter || modelFilter);

  const result = await klecxResult(() =>
    listSpeechCache(actor, {
      key: keyFilter || undefined,
      voice: voiceFilter || undefined,
      model: modelFilter || undefined,
      cursor: cursor || undefined,
    })
  );

  const canCheckConnection = access.permissions.has("settings.manage");
  const data = result.data;
  const snapshot = data?.snapshot ?? null;
  const snapshotSharePct =
    snapshot && snapshot.totalBytes > 0
      ? Math.round((snapshot.speechCacheBytes / snapshot.totalBytes) * 1000) /
        10
      : null;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        breadcrumbs={[
          { label: "Operations" },
          { label: "Read-aloud cache" },
        ]}
        title="Read-aloud cache"
        description="Shared natural-voice MP3 clips in Klecx. Rows store no text: when a listener reports a broken or mispronounced clip, ask them to press Copy diagnostic id in the read-aloud player and search that key below."
        actions={
          <Link
            href={buildFilterHref({
              key: keyFilter || undefined,
              voice: voiceFilter || undefined,
              model: modelFilter || undefined,
            })}
            prefetch={false}
            className="bg-card hover:bg-muted inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium"
          >
            Refresh
          </Link>
        }
      />

      {result.error ? (
        <ErrorState
          title="Could not load read-aloud cache from Klecx"
          message={result.error.message}
          requestId={result.error.requestId}
          action={
            canCheckConnection ? (
              <Link
                href="/admin/connection"
                className="bg-card hover:bg-muted inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium"
              >
                Check connection
              </Link>
            ) : undefined
          }
        />
      ) : data ? (
        <>
          <section
            aria-label="Read-aloud cache totals"
            className="grid gap-4 sm:grid-cols-3"
          >
            <div className="bg-card rounded-lg border p-4">
              <p className="text-muted-foreground text-xs font-medium">
                Cached clips
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {data.totals.entries.toLocaleString("en-US")}
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                Evicted automatically after 90 days unused
              </p>
            </div>

            <div className="bg-card rounded-lg border p-4">
              <p className="text-muted-foreground text-xs font-medium">
                Synthesized audio cached
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {formatSpeechDuration(data.totals.seconds)}
              </p>
              <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                {data.totals.seconds.toLocaleString("en-US", {
                  maximumFractionDigits: 1,
                })}{" "}
                seconds total
              </p>
            </div>

            <div className="bg-card rounded-lg border p-4">
              <p className="text-muted-foreground text-xs font-medium">
                Storage used
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {formatSpeechBytes(data.totals.bytes)}
              </p>
              <p className="text-muted-foreground mt-1 text-xs">
                {snapshot
                  ? `Daily snapshot (${snapshot.day}): ${formatSpeechBytes(snapshot.speechCacheBytes)}${snapshotSharePct !== null ? ` · ${snapshotSharePct}% of Klecx stored files` : ""}`
                  : "48 kbps private MP3 files in Cloudinary"}
              </p>
            </div>
          </section>

          <section
            aria-labelledby="speech-cache-search-heading"
            className="bg-card rounded-lg border p-4"
          >
            <h2
              id="speech-cache-search-heading"
              className="mb-3 text-sm font-medium"
            >
              Find cached clips
            </h2>
            <form
              method="GET"
              action={SPEECH_CACHE_PATH}
              className="grid gap-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="space-y-1.5 sm:col-span-5">
                <Label htmlFor="speech-key">Diagnostic ID (cache key)</Label>
                <Input
                  id="speech-key"
                  name="key"
                  defaultValue={keyFilter}
                  placeholder="Full 64-character SHA-256 key or prefix…"
                  className="font-mono text-xs"
                  maxLength={128}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="speech-voice">Voice</Label>
                <select
                  id="speech-voice"
                  name="voice"
                  defaultValue={voiceFilter}
                  className="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
                >
                  <option value="">All voices</option>
                  {SPEECH_VOICES.map((v, idx) => (
                    <option key={v} value={v}>
                      Voice {idx + 1} · {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="speech-model">Model</Label>
                <Input
                  id="speech-model"
                  name="model"
                  defaultValue={modelFilter}
                  placeholder="All models"
                  className="font-mono text-xs"
                  maxLength={128}
                />
              </div>

              <div className="flex items-center gap-2 sm:col-span-2">
                <Button type="submit" size="sm" className="h-9">
                  Search
                </Button>
                {hasFilters ? (
                  <Link
                    href={SPEECH_CACHE_PATH}
                    className="text-muted-foreground hover:text-foreground text-xs underline"
                  >
                    Clear
                  </Link>
                ) : null}
              </div>
            </form>
          </section>

          <section aria-labelledby="speech-cache-list-heading" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2
                id="speech-cache-list-heading"
                className="text-sm font-medium"
              >
                {hasFilters ? "Matching clips" : "Recent clips (by last play)"}
              </h2>
              {cursor ? (
                <Link
                  href={buildFilterHref({
                    key: keyFilter || undefined,
                    voice: voiceFilter || undefined,
                    model: modelFilter || undefined,
                  })}
                  className="text-muted-foreground hover:text-foreground text-xs underline"
                >
                  First page
                </Link>
              ) : null}
            </div>

            {data.items.length === 0 ? (
              <EmptyState
                title={
                  hasFilters
                    ? "No cached clips match these filters"
                    : "Read-aloud cache is empty"
                }
                description={
                  hasFilters
                    ? "Check the diagnostic ID or clear the voice and model filters."
                    : "Clips appear here once people play responses or documents with natural voices."
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    Read-aloud cached audio entries
                  </caption>
                  <thead className="bg-muted/50 text-start">
                    <tr>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Diagnostic ID (key)
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Voice
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Model
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-end font-medium"
                      >
                        Length
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-end font-medium"
                      >
                        Size
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Created
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-start font-medium"
                      >
                        Last played
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-end font-medium"
                      >
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr key={item.key} className="border-t align-middle">
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <code
                              title={item.key}
                              className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs"
                            >
                              {item.key.length > 20
                                ? `${item.key.slice(0, 12)}…${item.key.slice(-6)}`
                                : item.key}
                            </code>
                            <CopyCacheKeyButton cacheKey={item.key} />
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {voiceDisplayLabel(item.voiceId)}
                        </td>
                        <td className="px-3 py-2">
                          <code className="text-muted-foreground font-mono text-xs">
                            {item.modelId}
                          </code>
                        </td>
                        <td className="px-3 py-2 text-end whitespace-nowrap tabular-nums">
                          {formatSpeechDuration(item.seconds)}
                        </td>
                        <td className="px-3 py-2 text-end whitespace-nowrap tabular-nums">
                          {formatSpeechBytes(item.bytes)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <DateTime value={item.createdAt} />
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <DateTime value={item.lastUsedAt} />
                        </td>
                        <td className="px-3 py-2 text-end">
                          <DeleteSpeechCacheButton
                            cacheKey={item.key}
                            voiceId={item.voiceId}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data.nextCursor ? (
              <div className="flex justify-end">
                <Link
                  href={buildFilterHref({
                    key: keyFilter || undefined,
                    voice: voiceFilter || undefined,
                    model: modelFilter || undefined,
                    cursor: data.nextCursor,
                  })}
                  className="bg-card hover:bg-muted inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium"
                >
                  Next page
                </Link>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
