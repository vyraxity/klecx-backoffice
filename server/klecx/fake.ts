import "server-only";
import { randomUUID } from "node:crypto";
import { jwtVerify } from "jose";
import { z } from "zod";
import { getKlecxConfig } from "@/server/klecx/config";
import {
  bodyHash,
  TOKEN_ISSUER,
  TOKEN_LIFETIME_S,
  TOKEN_SCHEME,
} from "@/server/klecx/token";
import { patternToRegExp } from "@/lib/klecx/routes";
import { klecxMetaSchema, type KlecxMeta } from "@/lib/schemas/klecx/meta";
import type { KlecxFeatureState } from "@/lib/schemas/klecx/features";
import recorded from "@/lib/klecx/recorded-meta.json";

/**
 * An in-process fake of Klecx's admin API (Step 2.2), for tests and local
 * Playwright runs (`KLECX_FAKE=true`; `server/env.ts` refuses it on preview and
 * production). It checks tokens the way Klecx does (`server/http/admin-token.ts`
 * there: signature, issuer, audience, lifetime, `htm`/`htu`/`bh`, single-use
 * `jti`, the route's permission) and answers in Klecx's shapes, so the client
 * is tested against the real contract.
 *
 * Routes: everything in the recorded `meta` exists (same permissions). A route
 * has behaviour when `FAKE_ROUTES` has a handler for it; the others answer 501
 * `not_in_fake`. `fakeKlecx` lets tests make the next answers fail, hang or
 * carry another `meta`.
 *
 * **Adding a route** (a later step that calls a new Klecx route): add its data
 * to `FakeState` / `freshState()` if it keeps any, and a handler to
 * `FAKE_ROUTES` under `"<METHOD> <pattern as in meta>"`. A handler gets the
 * path parameters, the parsed JSON body and the verified claims, and returns
 * `ok(data)` or `fail(status, code, message)`. If Klecx's `meta` doesn't list
 * the route yet, re-record `lib/klecx/recorded-meta.json` first.
 */

const FEATURE_KEYS = [
  "ai",
  "webSearch",
  "voiceInput",
  "naturalVoices",
  "documentReview",
  "collaboration",
  "signups",
  "checkout",
] as const;

type RecordedRequest = {
  method: string;
  path: string;
  idempotencyKey: string | null;
  requestId: string | null;
  /** The verified token's claims (null if refused). */
  claims: Record<string, unknown> | null;
  status: number;
};

/** The fake's data, per route family. Reset by `fakeKlecx.reset()`. */
type FakeState = {
  features: Map<string, KlecxFeatureState>;
  jtis: Map<string, number>;
  failures: { status: number; code: string; message: string }[];
  hangs: number;
  meta: KlecxMeta | null;
  requests: RecordedRequest[];
  /** Step 3.4: a month's cost summary numbers (yyyy-mm → fields of `current`), zero otherwise. */
  costMonths: Map<string, Partial<FakeCostPeriod>>;
  /** Step 3.4: stored bytes captured per day (yyyy-mm-dd). */
  storedBytes: Map<string, number>;
};

/** The numeric fields of Klecx's `/costs/summary` period (Step 3.2). */
export type FakeCostPeriod = {
  calls: number;
  failedCalls: number;
  searches: number;
  searchQueries: number;
  providerCostMicroUsd: number;
  creditsCharged: number;
  listValueMicroUsd: number;
  realizedValueMicroUsd: number;
  grossRevenueMicroUsd: number;
  taxMicroUsd: number;
  refundsMicroUsd: number;
  providerFeeMicroUsd: number | null;
  paymentCount: number;
  refundCount: number;
  disputeCount: number;
  breakageMicroUsd: number;
};

function freshState(): FakeState {
  return {
    features: new Map(
      FEATURE_KEYS.map((key) => [
        key,
        { key, enabled: true, disabledByEnv: false, paused: null },
      ])
    ),
    jtis: new Map(),
    failures: [],
    hangs: 0,
    meta: null,
    requests: [],
    costMonths: new Map(),
    storedBytes: new Map(),
  };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function fakeRange(query: URLSearchParams) {
  const from = query.get("from") ?? "";
  const to = query.get("to") ?? "";
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) return null;
  const days =
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000
    ) + 1;
  return days > 366 ? null : { from, to, days };
}

/** The summary of a range: the fake keeps numbers per month and answers a month's range with them. */
function fakeCostPeriod(range: { from: string; to: string; days: number }) {
  const set =
    range.from.slice(0, 7) === range.to.slice(0, 7)
      ? (state.costMonths.get(range.from.slice(0, 7)) ?? {})
      : {};
  const p: FakeCostPeriod = {
    calls: 0,
    failedCalls: 0,
    searches: 0,
    searchQueries: 0,
    providerCostMicroUsd: 0,
    creditsCharged: 0,
    listValueMicroUsd: 0,
    realizedValueMicroUsd: 0,
    grossRevenueMicroUsd: 0,
    taxMicroUsd: 0,
    refundsMicroUsd: 0,
    providerFeeMicroUsd: null,
    paymentCount: 0,
    refundCount: 0,
    disputeCount: 0,
    breakageMicroUsd: 0,
    ...set,
  };
  const net = p.grossRevenueMicroUsd - p.refundsMicroUsd;
  const margin = p.realizedValueMicroUsd - p.providerCostMicroUsd;
  return {
    ...range,
    ...p,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    audioInputTokens: 0,
    audioSeconds: 0,
    images: 0,
    marginMicroUsd: margin,
    marginPct: null,
    listMarginMicroUsd: p.listValueMicroUsd - p.providerCostMicroUsd,
    listMarginPct: null,
    netRevenueBeforeFeesMicroUsd: net,
  };
}

let state = freshState();

// ── Route handlers ─────────────────────────────────────────────────────────

type FakeContext = {
  /** Path parameters by name (`:key` → `params.key`). */
  params: Record<string, string>;
  query: URLSearchParams;
  /** The parsed JSON body (undefined when none). */
  body: unknown;
  /** The verified token claims (sub = the admin id, perms, reason…). */
  claims: { sub: string; email: string; perms: string[]; reason?: string };
  meta: KlecxMeta;
  audience: string;
};
type FakeResult =
  | { status: number; data: unknown }
  | {
      status: number;
      error: { code: string; message: string; details?: unknown };
    };
type FakeHandler = (ctx: FakeContext) => FakeResult | Promise<FakeResult>;

const ok = (data: unknown, status = 200): FakeResult => ({ status, data });
const fail = (
  status: number,
  code: string,
  message: string,
  details?: unknown
): FakeResult => ({
  status,
  error: { code, message, ...(details !== undefined ? { details } : {}) },
});

const featureBody = z.object({
  enabled: z.boolean(),
  reason: z.string().max(500).optional(),
});

/** `"<METHOD> <pattern>"` → behaviour. */
const FAKE_ROUTES: Record<string, FakeHandler> = {
  "GET /api/v1/admin/costs/summary": ({ query }) => {
    const range = fakeRange(query);
    if (!range) return fail(400, "validation_error", "Invalid range");
    return ok({
      range,
      current: fakeCostPeriod(range),
      previous: fakeCostPeriod(range),
      searches: {
        month: range.to.slice(0, 7),
        monthToDateRequests: 0,
        monthToDateQueries: 0,
        freeRequestsPerMonth: 5000,
        freeRequestsRemaining: 5000,
        today: range.to,
        todayRequests: 0,
        dailyRequestCap: 1500,
      },
    });
  },

  "GET /api/v1/admin/usage/snapshot": ({ query }) => {
    const range = fakeRange(query);
    if (!range) return fail(400, "validation_error", "Invalid range");
    const days = [...state.storedBytes]
      .filter(([d]) => d >= range.from && d <= range.to)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, totalBytes]) => ({
        day,
        captured: true,
        storage: {
          attachmentBytes: totalBytes,
          attachmentCount: 0,
          speechCacheBytes: 0,
          speechCacheEntries: 0,
          speechCacheSeconds: 0,
          exportBytes: 0,
          supportScreenshotBytes: 0,
          totalBytes,
        },
        emails: { total: 0, notification: 0, authAndTransactional: 0 },
        accounts: {
          active: 0,
          payingTotal: 0,
          payingByPlan: null,
          payingByPlanInterval: null,
        },
      }));
    return ok({ range, latest: days[days.length - 1] ?? null, days });
  },

  "GET /api/v1/admin/meta": ({ meta, audience }) =>
    ok({ ...meta, environment: audience, version: "fake" }),

  "GET /api/v1/admin/features": () => ok([...state.features.values()]),

  "PUT /api/v1/admin/features/:key": ({ params, body, claims }) => {
    const current = state.features.get(params.key!);
    if (!current) return fail(404, "not_found", "Feature not found");
    const parsed = featureBody.safeParse(body);
    if (!parsed.success) return fail(422, "validation_error", "Invalid input");
    const next: KlecxFeatureState = parsed.data.enabled
      ? { ...current, enabled: !current.disabledByEnv, paused: null }
      : {
          ...current,
          enabled: false,
          paused: {
            reason: parsed.data.reason ?? null,
            since: new Date().toISOString(),
            byUserId: null,
            byAdminId: claims.sub,
          },
        };
    state.features.set(params.key!, next);
    return ok(next);
  },
};

export const fakeKlecx = {
  /** Back to the initial state (every feature on, no queued failures). */
  reset() {
    state = freshState();
  },
  /** The next answer is this error (after the token checks pass). */
  failNext(
    status: number,
    code = "internal_error",
    message = "Something went wrong"
  ) {
    state.failures.push({ status, code, message });
  },
  /** The next request never answers (until the client's timeout aborts it). */
  hangNext(count = 1) {
    state.hangs += count;
  },
  /** Serve another `meta` (null = the recorded one). */
  setMeta(meta: KlecxMeta | null) {
    state.meta = meta;
  },
  /** Step 3.4: the numbers `/costs/summary` answers for a month's range (other fields 0). */
  setCostMonth(month: string, values: Partial<FakeCostPeriod>) {
    state.costMonths.set(month, values);
  },
  /** Step 3.4: Klecx's stored bytes on a day (`/usage/snapshot`). */
  setStoredBytes(day: string, totalBytes: number) {
    state.storedBytes.set(day, totalBytes);
  },
  get requests(): readonly RecordedRequest[] {
    return state.requests;
  },
};

/** The recorded `meta` (Klecx's real answer at the commit in `recordedFrom`). */
export function recordedKlecxMeta(): KlecxMeta {
  return klecxMetaSchema.parse(recorded.meta);
}

const claimsSchema = z.object({
  sub: z.string().min(1).max(128),
  email: z.string().min(3).max(320),
  perms: z.array(z.string().min(1).max(64)).max(200),
  jti: z.string().min(16).max(128),
  iat: z.number().int(),
  exp: z.number().int(),
  htm: z.string(),
  htu: z.string(),
  bh: z.string().optional(),
  rid: z.string().max(128).optional(),
  reason: z.string().max(500).optional(),
});

function json(status: number, payload: unknown, requestId: string): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json", "x-request-id": requestId },
  });
}

function error(
  status: number,
  code: string,
  message: string,
  requestId: string,
  details?: unknown
) {
  return json(
    status,
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        requestId,
      },
    },
    requestId
  );
}

/** A `fetch` that answers like Klecx's admin API. */
export async function fakeKlecxFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const config = getKlecxConfig();
  if (!config || config.mode !== "fake")
    throw new TypeError("fake Klecx: KLECX_FAKE isn't on");
  const url = new URL(input);
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  const requestId = headers.get("x-request-id") ?? randomUUID();
  const rawBody = typeof init.body === "string" ? init.body : "";
  const record: RecordedRequest = {
    method,
    path: `${url.pathname}${url.search}`,
    idempotencyKey: headers.get("idempotency-key"),
    requestId: headers.get("x-request-id"),
    claims: null,
    status: 0,
  };
  state.requests.push(record);
  const answer = (res: Response) => {
    record.status = res.status;
    return res;
  };

  if (state.hangs > 0) {
    state.hangs -= 1;
    return new Promise<Response>((_, reject) => {
      const signal = init.signal;
      if (!signal) return;
      const abort = () =>
        reject(signal.reason ?? new DOMException("aborted", "AbortError"));
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  }

  const meta = state.meta ?? recordedKlecxMeta();
  const route = meta.routes.find(
    (r) => r.method === method && patternToRegExp(r.path).test(url.pathname)
  );
  if (!route) return answer(error(404, "not_found", "Not found", requestId));

  // ── The token, checked like Klecx's verifyAdminToken() ──────────────────
  const invalid = () =>
    answer(error(401, "admin_token_invalid", "Admin token invalid", requestId));
  const auth = headers.get("authorization") ?? "";
  if (!auth.startsWith(`${TOKEN_SCHEME} `)) return invalid();
  let claims: z.infer<typeof claimsSchema>;
  let rawClaims: Record<string, unknown>;
  try {
    const { payload, protectedHeader } = await jwtVerify(
      auth.slice(TOKEN_SCHEME.length + 1),
      config.publicKey,
      {
        algorithms: ["EdDSA"],
        issuer: TOKEN_ISSUER,
        audience: config.audience,
        clockTolerance: 30,
        requiredClaims: ["iat", "exp", "jti", "sub"],
      }
    );
    if (protectedHeader.kid !== config.keyId) return invalid();
    claims = claimsSchema.parse(payload);
    rawClaims = payload;
  } catch {
    return invalid();
  }
  if (claims.exp - claims.iat > TOKEN_LIFETIME_S) return invalid();
  if (claims.htm !== method || claims.htu !== `${url.pathname}${url.search}`)
    return invalid();
  const isRead = method === "GET" || method === "HEAD";
  if (
    (!isRead || claims.bh !== undefined || rawBody.length > 0) &&
    claims.bh !== bodyHash(rawBody)
  )
    return invalid();
  const now = Date.now();
  for (const [k, until] of state.jtis) if (until <= now) state.jtis.delete(k);
  if (state.jtis.has(claims.jti)) return invalid();
  state.jtis.set(claims.jti, now + 120_000);
  record.claims = rawClaims;

  if (route.permission && !claims.perms.includes(route.permission)) {
    return answer(
      error(
        403,
        "admin_permission_missing",
        "Missing admin permission",
        requestId,
        { permission: route.permission }
      )
    );
  }

  const failure = state.failures.shift();
  if (failure)
    return answer(
      error(failure.status, failure.code, failure.message, requestId)
    );

  const handler = FAKE_ROUTES[`${method} ${route.path}`];
  if (!handler) {
    return answer(
      error(
        501,
        "not_in_fake",
        `The fake Klecx doesn't implement ${method} ${route.path} yet`,
        requestId
      )
    );
  }
  let body: unknown;
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return answer(error(400, "bad_request", "Malformed JSON", requestId));
    }
  }
  const values = patternToRegExp(route.path).exec(url.pathname)!.slice(1);
  const names = route.path
    .split("/")
    .filter((seg) => seg.startsWith(":"))
    .map((seg) => seg.slice(1));
  const params = Object.fromEntries(
    names.map((n, i) => [n, decodeURIComponent(values[i] ?? "")])
  );
  const result = await handler({
    params,
    query: url.searchParams,
    body,
    claims,
    meta,
    audience: config.audience,
  });
  return answer(
    "error" in result
      ? error(
          result.status,
          result.error.code,
          result.error.message,
          requestId,
          result.error.details
        )
      : json(result.status, { data: result.data }, requestId)
  );
}
