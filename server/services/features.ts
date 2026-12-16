import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import {
  authorize,
  hasPermission,
  Refused,
  type Actor,
  type AdminAccess,
} from "@/server/authz/permissions";
import {
  createKlecxClient,
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import { getKlecxConfig } from "@/server/klecx/config";
import { errInfo, log } from "@/server/log";
import {
  klecxFeatureHistorySchema,
  klecxFeatureListSchema,
  klecxFeatureStateSchema,
  type KlecxFeatureState,
} from "@/lib/schemas/klecx/features";
import {
  isDefaultOff,
  isHighImpactPause,
  isHighImpactTurnOn,
  isKnownFeatureSwitch,
  pauseConfirmPhraseFor,
  turnOnConfirmPhraseFor,
} from "@/lib/features/catalog";

/**
 * Operations → Feature switches (Step 6.1, `ADMIN_CONSOLE.md` §25).
 *
 * - Reads live switch states from Klecx (`GET /api/v1/admin/features`) and
 *   pause/resume history from Klecx's `audit_logs`
 *   (`GET /api/v1/admin/features/history`), resolving backoffice staff names
 *   from the backoffice `admins` table.
 * - Writes go through `PUT /api/v1/admin/features/:key` with a required reason
 *   and an idempotency key. Pausing `ai` or `signups` requires a fresh step-up
 *   code and the exact typed confirmation (`"pause ai"` / `"pause signups"`);
 *   so does turning on `imageGeneration`, which is off by default (`"turn on images"`).
 * - The console top-bar banner reads a brief in-process cache (30 s TTL, 1.5 s
 *   soft timeout, fail-open) so navigating the console never waits on Klecx on
 *   every request. Writes and page loads sync the cache immediately.
 */

export type FeatureSwitchActorInfo = {
  adminId: string | null;
  adminName: string | null;
  adminEmail: string | null;
  userId: string | null;
};

export type FeatureSwitchChangeView = {
  reason: string | null;
  since: string;
  by: FeatureSwitchActorInfo;
};

export type FeatureSwitchView = {
  key: string;
  enabled: boolean;
  /** False for a switch that is off until an admin turns it on (image generation). */
  defaultEnabled: boolean;
  disabledByEnv: boolean;
  paused: FeatureSwitchChangeView | null;
  /** An admin turned on a switch that is off by default. */
  turnedOn: FeatureSwitchChangeView | null;
};

export type FeatureHistoryItemView = {
  id: string;
  key: string;
  action: "FEATURE_PAUSED" | "FEATURE_RESUMED";
  reason: string | null;
  by: FeatureSwitchActorInfo;
  backofficeRequestId: string | null;
  createdAt: string;
};

export type FeatureHistoryPageView = {
  items: FeatureHistoryItemView[];
  nextCursor: string | null;
};

export type PausedSwitchBannerItem = {
  key: string;
  reason: string | null;
  since: string;
};

export type FeatureSwitchesPageData = {
  switches: FeatureSwitchView[] | null;
  switchesError: KlecxErrorView | null;
  history: FeatureHistoryPageView | null;
  historyError: KlecxErrorView | null;
};

const SAFE_KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MIN_REASON_LENGTH = 3;
const MAX_REASON_LENGTH = 500;

async function resolveAdminLookup(
  adminIds: Iterable<string | null | undefined>
): Promise<Map<string, { name: string | null; email: string }>> {
  const unique = [...new Set([...adminIds].filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const rows = await db.admin.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true, email: true },
  });
  return new Map(rows.map((r) => [r.id, { name: r.name, email: r.email }]));
}

function toPausedBannerItems(
  flags: readonly KlecxFeatureState[]
): PausedSwitchBannerItem[] {
  return flags
    .filter((f) => f.paused !== null)
    .map((f) => ({
      key: f.key,
      reason: f.paused!.reason,
      since: f.paused!.since,
    }));
}

// ── Top-bar banner cache (short TTL, single-flight, fail-open) ─────────────

export const BANNER_CACHE_TTL_MS = 30_000;
const BANNER_ERROR_BACKOFF_MS = 15_000;
const BANNER_SOFT_TIMEOUT_MS = 1_500;

type BannerCacheEntry = {
  paused: PausedSwitchBannerItem[];
  fetchedAt: number;
  ttlMs: number;
};

let bannerCache: BannerCacheEntry | null = null;
let bannerInflight: Promise<PausedSwitchBannerItem[]> | null = null;
let bannerSoftTimeoutOverride: number | null = null;

/** Keep the top-bar banner in sync immediately after reading or changing switches. */
export function syncFeatureBannerCache(flags: readonly KlecxFeatureState[]) {
  bannerCache = {
    paused: toPausedBannerItems(flags),
    fetchedAt: Date.now(),
    ttlMs: BANNER_CACHE_TTL_MS,
  };
}

/** Apply a single switch update to the banner cache (or invalidate if uncached). */
function applyFlagUpdateToBannerCache(updated: KlecxFeatureState) {
  if (!bannerCache) return;
  const others = bannerCache.paused.filter((p) => p.key !== updated.key);
  const next = updated.paused
    ? [
        ...others,
        {
          key: updated.key,
          reason: updated.paused.reason,
          since: updated.paused.since,
        },
      ]
    : others;
  bannerCache = {
    paused: next,
    fetchedAt: Date.now(),
    ttlMs: BANNER_CACHE_TTL_MS,
  };
}

/** Clear the banner cache (tests, or when forcing a fresh fetch). */
export function resetFeatureBannerCacheForTests() {
  bannerCache = null;
  bannerInflight = null;
  bannerSoftTimeoutOverride = null;
}

/** Tests: override the banner soft timeout in milliseconds. */
export function setBannerSoftTimeoutForTests(ms: number | null) {
  bannerSoftTimeoutOverride = ms;
}

/**
 * Brief, cached check of paused Klecx feature switches for the console top bar
 * (Step 6.1).
 *
 * - Returns `[]` immediately when the admin lacks `features.read` or Klecx is
 *   not configured (zero DB queries, zero network calls).
 * - Serves fresh cached results in memory for 30 s.
 * - Coalesces concurrent refreshes and fails open after 1.5 s (keeping the last
 *   known state with a 15 s error backoff) so a slow or unreachable Klecx never
 *   delays every backoffice page.
 */
export async function getPausedFeaturesForBanner(caller: {
  adminId: string;
  sessionId: string;
  email: string;
  access: AdminAccess;
}): Promise<PausedSwitchBannerItem[]> {
  if (!hasPermission(caller.access, "features.read")) return [];
  if (!getKlecxConfig()) return [];

  const now = Date.now();
  if (bannerCache && now - bannerCache.fetchedAt < bannerCache.ttlMs) {
    return bannerCache.paused;
  }

  const refresh = (bannerInflight ??= (async () => {
    try {
      const requestId = `banner-${randomUUID().slice(0, 8)}`;
      const actor: Actor = {
        id: caller.adminId,
        sessionId: caller.sessionId,
        access: caller.access,
        requestId,
        ip: null,
      };
      const klecx = createKlecxClient(actor, {
        adminId: caller.adminId,
        email: caller.email,
        permissions: caller.access.permissions,
        requestId,
      });
      const flags = await klecx.get(
        "/api/v1/admin/features",
        klecxFeatureListSchema
      );
      const paused = toPausedBannerItems(flags);
      bannerCache = {
        paused,
        fetchedAt: Date.now(),
        ttlMs: BANNER_CACHE_TTL_MS,
      };
      return paused;
    } catch (err) {
      log.warn(
        { err: errInfo(err), adminId: caller.adminId },
        "feature_banner_refresh_failed"
      );
      const fallback = bannerCache?.paused ?? [];
      bannerCache = {
        paused: fallback,
        fetchedAt: Date.now(),
        ttlMs: BANNER_ERROR_BACKOFF_MS,
      };
      return fallback;
    } finally {
      bannerInflight = null;
    }
  })());

  const budgetMs = bannerSoftTimeoutOverride ?? BANNER_SOFT_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      refresh,
      new Promise<PausedSwitchBannerItem[]>((resolve) => {
        timer = setTimeout(
          () => resolve(bannerCache?.paused ?? []),
          budgetMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ── Feature switches page reads ────────────────────────────────────────────

/** Read live switch states from Klecx (`features.read`) and resolve backoffice admin names. */
export async function listFeatureSwitches(
  actor: Actor
): Promise<FeatureSwitchView[]> {
  await authorize(actor, "features.read", { action: "feature.list" });
  const klecx = await klecxFor(actor);
  const flags = await klecx.get(
    "/api/v1/admin/features",
    klecxFeatureListSchema
  );
  syncFeatureBannerCache(flags);

  const admins = await resolveAdminLookup(
    flags.flatMap((f) => [f.paused?.byAdminId, f.turnedOn?.byAdminId])
  );
  const changeView = (
    change: KlecxFeatureState["paused"]
  ): FeatureSwitchChangeView | null => {
    if (!change) return null;
    const adminInfo = change.byAdminId ? admins.get(change.byAdminId) : undefined;
    return {
      reason: change.reason,
      since: change.since,
      by: {
        adminId: change.byAdminId,
        adminName: adminInfo?.name ?? null,
        adminEmail: adminInfo?.email ?? null,
        userId: change.byUserId,
      },
    };
  };
  return flags.map((f) => ({
    key: f.key,
    enabled: f.enabled,
    defaultEnabled: f.defaultEnabled,
    disabledByEnv: f.disabledByEnv,
    paused: changeView(f.paused),
    turnedOn: changeView(f.turnedOn),
  }));
}

/** Read switch change history from Klecx's `audit_logs` (`features.read`). */
export async function listFeatureSwitchHistory(
  actor: Actor,
  opts: { key?: string; limit?: number; cursor?: string } = {}
): Promise<FeatureHistoryPageView> {
  await authorize(actor, "features.read", { action: "feature.history" });

  const params = new URLSearchParams();
  if (opts.key) {
    if (!isKnownFeatureSwitch(opts.key)) {
      throw new Refused("invalid", `Unknown feature switch "${opts.key}".`);
    }
    params.set("key", opts.key);
  }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  params.set("limit", String(limit));
  if (opts.cursor) params.set("cursor", opts.cursor);

  const klecx = await klecxFor(actor);
  const path = `/api/v1/admin/features/history?${params.toString()}`;
  const res = await klecx.get(path, klecxFeatureHistorySchema);
  const admins = await resolveAdminLookup(res.items.map((i) => i.byAdminId));

  return {
    items: res.items.map((i) => {
      const adminInfo = i.byAdminId ? admins.get(i.byAdminId) : undefined;
      return {
        id: i.id,
        key: i.key,
        action: i.action,
        reason: i.reason,
        by: {
          adminId: i.byAdminId,
          adminName: adminInfo?.name ?? null,
          adminEmail: adminInfo?.email ?? i.byAdminEmail,
          userId: i.byUserId,
        },
        backofficeRequestId: i.backofficeRequestId,
        createdAt: i.createdAt,
      };
    }),
    nextCursor: res.nextCursor,
  };
}

/**
 * Load both switches and history for the Operations → Feature switches page.
 * Each section handles `KlecxError` independently so a missing or slow history
 * endpoint never blocks pausing/resuming the kill switch during an incident.
 */
export async function loadFeatureSwitchesPage(
  actor: Actor,
  opts: { switchKey?: string; cursor?: string; limit?: number } = {}
): Promise<FeatureSwitchesPageData> {
  await authorize(actor, "features.read", { action: "feature.list" });

  const validFilter =
    opts.switchKey && isKnownFeatureSwitch(opts.switchKey)
      ? opts.switchKey
      : undefined;

  const [switchesResult, historyResult] = await Promise.all([
    listFeatureSwitches(actor).then(
      (data) => ({ data, error: null }),
      (err) => {
        if (err instanceof KlecxError)
          return { data: null, error: err.toView() };
        throw err;
      }
    ),
    listFeatureSwitchHistory(actor, {
      key: validFilter,
      cursor: opts.cursor,
      limit: opts.limit ?? 25,
    }).then(
      (data) => ({ data, error: null }),
      (err) => {
        if (err instanceof KlecxError)
          return { data: null, error: err.toView() };
        throw err;
      }
    ),
  ]);

  return {
    switches: switchesResult.data,
    switchesError: switchesResult.error,
    history: historyResult.data,
    historyError: historyResult.error,
  };
}

// ── Feature switch writes ──────────────────────────────────────────────────

export type SetFeatureSwitchInput = {
  key: string;
  enabled: boolean;
  reason: string;
  /**
   * Required when pausing `ai` (`"pause ai"`) or `signups` (`"pause signups"`), and
   * when turning on `imageGeneration` (`"turn on images"`).
   */
  confirmPhrase?: string;
  /** One per form submission so retries never act twice. */
  idempotencyKey?: string;
};

/**
 * Pause or resume a feature switch in Klecx (`features.manage`).
 *
 * - Always requires a non-empty reason (3–500 chars), audited in both apps.
 * - Pausing `ai` or `signups` requires fresh step-up (TOTP within 5 min) AND
 *   the exact typed confirmation phrase (`"pause ai"` / `"pause signups"`).
 * - A switch that is off by default (`imageGeneration`) is turned on and off
 *   (audited `feature.turned_on` / `feature.turned_off`); turning it on requires
 *   step-up and `"turn on images"`.
 */
export async function setFeatureSwitch(
  actor: Actor,
  input: SetFeatureSwitchInput
): Promise<KlecxFeatureState> {
  const key = input.key.trim();
  if (!SAFE_KEY_RE.test(key)) {
    throw new Refused("invalid", "Invalid feature switch key.");
  }

  const defaultOff = isDefaultOff(key);
  const action = defaultOff
    ? input.enabled
      ? "feature.turned_on"
      : "feature.turned_off"
    : input.enabled
      ? "feature.resumed"
      : "feature.paused";
  const highImpact = input.enabled ? isHighImpactTurnOn(key) : isHighImpactPause(key);

  await authorize(actor, "features.manage", {
    action,
    stepUp: highImpact,
    targetType: "feature",
    targetId: key,
  });

  const reason = input.reason.trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    throw new Refused(
      "invalid",
      `Provide a reason between ${MIN_REASON_LENGTH} and ${MAX_REASON_LENGTH} characters.`
    );
  }

  if (highImpact) {
    const expected = input.enabled ? turnOnConfirmPhraseFor(key) : pauseConfirmPhraseFor(key);
    if (expected && input.confirmPhrase?.trim() !== expected) {
      throw new Refused(
        "invalid",
        `Type "${expected}" to confirm ${input.enabled ? "turning on" : "pausing"} ${key}.`
      );
    }
  }

  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const klecx = await klecxFor(actor);
  const updated = await klecx.put(
    `/api/v1/admin/features/${encodeURIComponent(key)}`,
    { enabled: input.enabled, reason },
    klecxFeatureStateSchema,
    {
      idempotencyKey,
      reason,
      audit: {
        action,
        targetType: "feature",
        targetId: key,
      },
    }
  );

  applyFlagUpdateToBannerCache(updated);
  return updated;
}
