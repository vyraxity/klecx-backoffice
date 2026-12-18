import "server-only";
import { setTimeout as sleep } from "node:timers/promises";
import type { z } from "zod";
import { db } from "@/server/db/client";
import { audit } from "@/server/audit";
import { errInfo, log } from "@/server/log";
import { auditRefusal, Refused, type Actor, type AdminAccess } from "@/server/authz/permissions";
import type { Permission } from "@/lib/permissions/catalog";
import { getKlecxConfig, type KlecxConfig } from "@/server/klecx/config";
import {
  signKlecxToken,
  TOKEN_SCHEME,
  type KlecxCaller,
} from "@/server/klecx/token";
import { fakeKlecxFetch } from "@/server/klecx/fake";
import {
  findKlecxRoute,
  type KlecxMethod,
  type KlecxRoute,
} from "@/lib/klecx/routes";
import {
  klecxDataEnvelope,
  klecxErrorEnvelope,
} from "@/lib/schemas/klecx/envelope";

/**
 * The one way the backoffice calls Klecx (guide A2, Step 2.2).
 *
 *     const klecx = await klecxFor(actor);
 *     const features = await klecx.get("/api/v1/admin/features", klecxFeatureListSchema);
 *     await klecx.put(`/api/v1/admin/features/${key}`, { enabled: false, reason }, klecxFeatureStateSchema, {
 *       idempotencyKey, reason, audit: { action: "feature.paused", targetType: "feature", targetId: key },
 *     });
 *
 * - Only routes listed in `KLECX_ROUTES` can be called; the admin must hold the
 *   route's permission, or the call is refused here (audited) before anything
 *   is sent. Klecx checks the token's permissions again.
 * - Every request carries its own signed token (`token.ts`) and the
 *   backoffice request id (`x-request-id`, which Klecx adopts as its own).
 * - Every answer is validated with a zod schema (`lib/schemas/klecx/*`);
 *   unknown keys are stripped. Klecx's `{ error: { code, message } }` becomes
 *   a `KlecxError` carrying both request ids.
 * - 10 s timeout. A GET is retried once (new token) after a network error, a
 *   timeout or a 502/503/504; a write never is.
 * - Every write needs an `Idempotency-Key` (one per form submission) and is
 *   written to the backoffice audit log with its result.
 */

export const KLECX_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 250;
const RETRYABLE_STATUS = new Set([502, 503, 504]);

/** Codes the backoffice itself gives (Klecx's own codes pass through). */
export type LocalKlecxErrorCode =
  | "klecx_not_configured"
  | "klecx_unreachable"
  | "klecx_timeout"
  | "klecx_bad_response";

export class KlecxError extends Error {
  constructor(
    /** Klecx's HTTP status; null when no answer came. */
    readonly status: number | null,
    /** Klecx's error code (`admin_token_invalid`, `not_found`…) or a local one. */
    readonly code: string,
    message: string,
    /** The backoffice request id (also sent to Klecx). */
    readonly requestId: string,
    /** Klecx's request id, when it answered. */
    readonly klecxRequestId: string | null = null,
    readonly details?: unknown
  ) {
    super(message);
    this.name = "KlecxError";
  }

  /** What a page or action shows (plain data). */
  toView(): KlecxErrorView {
    return {
      status: this.status,
      code: this.code,
      message: this.message,
      requestId: this.requestId,
      klecxRequestId: this.klecxRequestId,
    };
  }
}

export type KlecxErrorView = {
  status: number | null;
  code: string;
  message: string;
  requestId: string;
  klecxRequestId: string | null;
};

export type Transport = (url: string, init: RequestInit) => Promise<Response>;

let transportOverride: Transport | null = null;
let timeoutOverride: number | null = null;

/** Tests: send requests somewhere else (null = back to normal). */
export function setKlecxTransportForTests(t: Transport | null) {
  transportOverride = t;
}
/** Tests: a shorter timeout (null = 10 s). */
export function setKlecxTimeoutForTests(ms: number | null) {
  timeoutOverride = ms;
}

export type WriteOptions = {
  /** One per form submission: a retried submission never acts twice. */
  idempotencyKey: string;
  /** The admin's reason; signed into the token and kept in both audit logs. */
  reason?: string;
  /** The backoffice audit row written with the result. */
  audit: {
    action: string;
    targetType?: string;
    targetId?: string | null;
    /** Step 5.2: extra ids and numbers kept on the row (e.g. a credit delta). */
    metadata?: Record<string, string | number | boolean | null>;
  };
};

export type KlecxResult<T> = {
  data: T;
  status: number;
  /** Time of the last attempt, in milliseconds. */
  ms: number;
  attempts: number;
  klecxRequestId: string | null;
};

type RequestOptions = {
  body?: unknown;
  write?: WriteOptions;
  /**
   * Step 4.1: read a person's sign-in IPs under an approved reveal. Only for
   * `GET /api/v1/admin/users/:id/sign-in-ips` with `:id` = the reveal's
   * person; the client checks the approval itself (approved, unexpired, asked
   * by this admin) before it signs `ipSubject` + `approvalId` into the token.
   */
  ipReveal?: { subject: string; approvalId: string };
  /**
   * Step 5.2: sign the admin's credit-adjustment limits (from their roles)
   * and, for an approved adjustment the caller has just consumed, its id and
   * exact delta. Only for `POST /api/v1/admin/users/:id/credits/adjust`.
   */
  creditAdjust?: { approval?: { id: string; delta: number } };
  /**
   * Step 6.4: wait longer than `KLECX_TIMEOUT_MS` for a call that does real
   * work (running a background job now), at most `KLECX_LONG_TIMEOUT_MS`.
   */
  timeoutMs?: number;
};

/** Step 6.4: the longest a call may wait (a Klecx function may run 300 s). */
export const KLECX_LONG_TIMEOUT_MS = 300_000;

/** How long a call waits: 10 s, or what it asked for, between 10 s and 300 s. */
export function klecxTimeoutFor(requested?: number): number {
  if (!requested) return KLECX_TIMEOUT_MS;
  return Math.min(Math.max(requested, KLECX_TIMEOUT_MS), KLECX_LONG_TIMEOUT_MS);
}

export const SIGN_IN_IPS_ROUTE = "/api/v1/admin/users/:id/sign-in-ips";
export const DISPUTE_EVIDENCE_ROUTE =
  "/api/v1/admin/subscriptions/:id/dispute-evidence";
export const CREDIT_ADJUST_ROUTE = "/api/v1/admin/users/:id/credits/adjust";

export type KlecxClient = {
  readonly config: KlecxConfig | null;
  request<S extends z.ZodType>(
    method: KlecxMethod,
    path: string,
    schema: S,
    opts?: RequestOptions
  ): Promise<KlecxResult<z.infer<S>>>;
  get<S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>>;
  post<S extends z.ZodType>(
    path: string,
    body: unknown,
    schema: S,
    opts: WriteOptions
  ): Promise<z.infer<S>>;
  put<S extends z.ZodType>(
    path: string,
    body: unknown,
    schema: S,
    opts: WriteOptions
  ): Promise<z.infer<S>>;
  patch<S extends z.ZodType>(
    path: string,
    body: unknown,
    schema: S,
    opts: WriteOptions
  ): Promise<z.infer<S>>;
  delete<S extends z.ZodType>(
    path: string,
    schema: S,
    opts: WriteOptions
  ): Promise<z.infer<S>>;
};

/** The Klecx client for this staff member (their email and current permissions go into each token). */
export async function klecxFor(actor: Actor): Promise<KlecxClient> {
  const admin = await db.admin.findUniqueOrThrow({
    where: { id: actor.id },
    select: { email: true },
  });
  return createKlecxClient(actor, {
    adminId: actor.id,
    email: admin.email,
    permissions: actor.access.permissions,
    requestId: actor.requestId,
  });
}

/** The `sub` and `email` Klecx sees for the backoffice's own scheduled jobs. */
export const SYSTEM_KLECX_ADMIN_ID = "system";
export const SYSTEM_KLECX_EMAIL = "system@backoffice.invalid";

/**
 * A **read-only** Klecx client for scheduled jobs, which have no staff member
 * (Step 4.4: the erased-notes clean-up). Only GET, only routes needing one of
 * `permissions`; a write is a programming error. Klecx sees `sub: "system"`.
 */
export function klecxForSystem(
  permissions: readonly Permission[],
  requestId: string
): Pick<KlecxClient, "get" | "config"> {
  const access: AdminAccess = {
    adminId: SYSTEM_KLECX_ADMIN_ID,
    permissions: new Set(permissions),
    roleKeys: [],
    isOwner: false,
    isAdminRole: false,
    creditAdjustLimit: null,
    creditAdjustDailyLimit: null,
  };
  const actor: Actor = { id: SYSTEM_KLECX_ADMIN_ID, sessionId: "system", access, requestId, ip: null };
  const client = createKlecxClient(actor, {
    adminId: SYSTEM_KLECX_ADMIN_ID,
    email: SYSTEM_KLECX_EMAIL,
    permissions,
    requestId,
  });
  return {
    config: client.config,
    get: (path, schema) => {
      const { route } = resolve("GET", path, client.config);
      // A refusal would be audited under a staff id that doesn't exist.
      if (route.permission && !access.permissions.has(route.permission))
        throw new Error(`System Klecx client: ${path} needs ${route.permission}`);
      return client.get(path, schema);
    },
  };
}

export function createKlecxClient(
  actor: Actor,
  caller: KlecxCaller
): KlecxClient {
  const config = getKlecxConfig();

  async function request<S extends z.ZodType>(
    method: KlecxMethod,
    path: string,
    schema: S,
    opts: RequestOptions = {}
  ): Promise<KlecxResult<z.infer<S>>> {
    const isWrite = method !== "GET";
    if (isWrite && !opts.write)
      throw new Error(`Klecx ${method} ${path}: writes need WriteOptions`);
    const { route, url } = resolve(method, path, config);

    if (route.permission && !actor.access.permissions.has(route.permission)) {
      await auditRefusal(
        actor,
        opts.write?.audit.action ?? "klecx.read",
        route.permission,
        "forbidden",
        {
          targetType: opts.write?.audit.targetType,
          targetId: opts.write?.audit.targetId,
        }
      );
      throw new Refused("forbidden", "You don't have permission to do this.");
    }
    if (opts.ipReveal)
      await checkIpReveal(actor, method, route, url, opts.ipReveal);
    if (opts.creditAdjust && (method !== "POST" || route.path !== CREDIT_ADJUST_ROUTE))
      throw new Error(`Klecx client: credit limits are only signed for ${CREDIT_ADJUST_ROUTE}`);

    try {
      if (!config) {
        throw new KlecxError(
          null,
          "klecx_not_configured",
          "The connection to Klecx isn't configured (KLECX_API_URL, KLECX_AUDIENCE, BACKOFFICE_SIGNING_KEY, BACKOFFICE_KEY_ID).",
          caller.requestId
        );
      }
      const result = await send(
        config,
        caller,
        method,
        url!,
        route,
        schema,
        opts,
        actor
      );
      if (opts.write)
        await auditWrite(actor, route, opts.write, {
          ok: true,
          status: result.status,
          klecxRequestId: result.klecxRequestId,
        });
      return result;
    } catch (err) {
      if (opts.write) {
        const ke = err instanceof KlecxError ? err : null;
        await auditWrite(actor, route, opts.write, {
          ok: false,
          status: ke?.status ?? null,
          code: ke?.code ?? "internal_error",
          klecxRequestId: ke?.klecxRequestId ?? null,
        });
      }
      throw err;
    }
  }

  const write =
    (method: KlecxMethod) =>
    <S extends z.ZodType>(
      path: string,
      body: unknown,
      schema: S,
      opts: WriteOptions
    ) =>
      request(method, path, schema, { body, write: opts }).then((r) => r.data);

  return {
    config,
    request,
    get: (path, schema) => request("GET", path, schema).then((r) => r.data),
    post: write("POST"),
    put: write("PUT"),
    patch: write("PATCH"),
    delete: (path, schema, opts) =>
      request("DELETE", path, schema, { write: opts }).then((r) => r.data),
  };
}

/** An IP reveal is signed only for its own routes and person, and only while the approval holds. */
async function checkIpReveal(
  actor: Actor,
  method: KlecxMethod,
  route: KlecxRoute,
  url: URL | null,
  reveal: { subject: string; approvalId: string }
) {
  const pathname = url?.pathname ?? "";
  const expectedSignInIps = SIGN_IN_IPS_ROUTE.replace(
    ":id",
    encodeURIComponent(reveal.subject)
  );
  const routeAllowed =
    (route.path === SIGN_IN_IPS_ROUTE &&
      (url === null || pathname === expectedSignInIps)) ||
    route.path === DISPUTE_EVIDENCE_ROUTE;
  const approval = await db.approvalRequest.findFirst({
    where: {
      id: reveal.approvalId,
      kind: "ip_reveal",
      requesterId: actor.id,
      targetUserId: reveal.subject,
      status: "APPROVED",
      validUntil: { gt: new Date() },
    },
    select: { id: true },
  });
  if (method !== "GET" || !routeAllowed || !approval) {
    await auditRefusal(
      actor,
      "user.ips_viewed",
      "users.ip.request",
      "forbidden",
      {
        targetType: "user",
        targetId: reveal.subject,
      }
    );
    throw new Refused("forbidden", "No approved IP reveal for this person.");
  }
}

/** Checks the path and finds its route in `KLECX_ROUTES` (a call to an unlisted route is a programming error). */
function resolve(
  method: KlecxMethod,
  path: string,
  config: KlecxConfig | null
): { route: KlecxRoute; url: URL | null } {
  if (!path.startsWith("/api/v1/admin/") || path.includes("#")) {
    throw new Error(`Klecx client: "${path}" isn't an admin API path`);
  }
  const base = config?.baseUrl ?? "http://klecx.invalid";
  const url = new URL(path, base);
  if (
    url.origin !== new URL(base).origin ||
    !url.pathname.startsWith("/api/v1/admin/")
  ) {
    throw new Error(`Klecx client: "${path}" leaves the admin API`);
  }
  const route = findKlecxRoute(method, url.pathname);
  if (!route)
    throw new Error(
      `Klecx client: ${method} ${url.pathname} isn't in KLECX_ROUTES (lib/klecx/routes.ts)`
    );
  return { route, url: config ? url : null };
}

async function send<S extends z.ZodType>(
  config: KlecxConfig,
  caller: KlecxCaller,
  method: KlecxMethod,
  url: URL,
  route: KlecxRoute,
  schema: S,
  opts: RequestOptions,
  actor: Actor
): Promise<KlecxResult<z.infer<S>>> {
  const transport: Transport =
    transportOverride ??
    (config.mode === "fake" ? fakeKlecxFetch : (u, init) => fetch(u, init));
  const timeoutMs = timeoutOverride ?? klecxTimeoutFor(opts.timeoutMs);
  const isWrite = method !== "GET";
  const body =
    isWrite && opts.body !== undefined ? JSON.stringify(opts.body) : "";
  const pathWithQuery = `${url.pathname}${url.search}`;
  const maxAttempts = isWrite ? 1 : 2;

  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const token = await signKlecxToken(config, {
      caller,
      method,
      pathWithQuery,
      body,
      reason: opts.write?.reason,
      ipReveal: opts.ipReveal,
      ...(opts.creditAdjust
        ? {
            credits: {
              limit: actor.access.creditAdjustLimit,
              dailyLimit: actor.access.creditAdjustDailyLimit,
              ...(opts.creditAdjust.approval ? { approval: opts.creditAdjust.approval } : {}),
            },
          }
        : {}),
    });
    const headers: Record<string, string> = {
      authorization: `${TOKEN_SCHEME} ${token}`,
      accept: "application/json",
      "x-request-id": caller.requestId,
    };
    if (isWrite) headers["idempotency-key"] = opts.write!.idempotencyKey;
    if (body) headers["content-type"] = "application/json";
    if (config.protectionBypass)
      headers["x-vercel-protection-bypass"] = config.protectionBypass;

    const logLine = {
      requestId: caller.requestId,
      adminId: caller.adminId,
      method,
      route: route.path,
      attempt,
    };
    const signal = AbortSignal.timeout(timeoutMs);
    let res: Response;
    try {
      res = await transport(url.toString(), {
        method,
        headers,
        ...(isWrite ? { body } : {}),
        signal,
        cache: "no-store",
        redirect: "manual",
      });
    } catch (err) {
      const timedOut = signal.aborted;
      log.warn(
        { ...logLine, ms: Date.now() - started, err: errInfo(err) },
        timedOut ? "klecx_timeout" : "klecx_unreachable"
      );
      if (attempt < maxAttempts) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      throw timedOut
        ? new KlecxError(
            null,
            "klecx_timeout",
            `Klecx didn't answer within ${Math.round(timeoutMs / 1000)} s.`,
            caller.requestId
          )
        : new KlecxError(
            null,
            "klecx_unreachable",
            "Klecx couldn't be reached.",
            caller.requestId
          );
    }

    const ms = Date.now() - started;
    const klecxRequestId = res.headers.get("x-request-id");
    if (RETRYABLE_STATUS.has(res.status) && attempt < maxAttempts) {
      log.warn({ ...logLine, status: res.status, ms }, "klecx_retry");
      await res.body?.cancel().catch(() => {});
      await sleep(RETRY_DELAY_MS);
      continue;
    }
    log.info({ ...logLine, status: res.status, ms }, "klecx_call");

    const text = await res.text().catch(() => "");
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!res.ok) {
      const parsed = klecxErrorEnvelope.safeParse(json);
      if (parsed.success) {
        const e = parsed.data.error;
        throw new KlecxError(
          res.status,
          e.code,
          e.message,
          caller.requestId,
          e.requestId ?? klecxRequestId,
          e.details
        );
      }
      throw new KlecxError(
        res.status,
        "klecx_bad_response",
        `Klecx answered HTTP ${res.status} without an error body${res.status === 401 || res.status === 403 ? " (is Vercel's deployment protection in the way?)" : ""}.`,
        caller.requestId,
        klecxRequestId
      );
    }

    const parsed = klecxDataEnvelope(schema).safeParse(json);
    if (!parsed.success) {
      // Paths only: never the values, which could be anything.
      log.error(
        {
          ...logLine,
          issues: parsed.error.issues.slice(0, 10).map((i) => i.path.join(".")),
        },
        "klecx_bad_response"
      );
      throw new KlecxError(
        res.status,
        "klecx_bad_response",
        "Klecx's answer didn't have the expected shape (the two apps may be on different versions).",
        caller.requestId,
        klecxRequestId
      );
    }
    return {
      data: (parsed.data as { data: z.infer<S> }).data,
      status: res.status,
      ms,
      attempts: attempt,
      klecxRequestId,
    };
  }
}

async function auditWrite(
  actor: Actor,
  route: KlecxRoute,
  write: WriteOptions,
  outcome: {
    ok: boolean;
    status: number | null;
    code?: string;
    klecxRequestId: string | null;
  }
) {
  await audit({
    adminId: actor.id,
    action: write.audit.action,
    permission: route.permission,
    targetType: write.audit.targetType ?? null,
    targetId: write.audit.targetId ?? null,
    reason: write.reason ?? null,
    metadata: {
      ...(write.audit.metadata ?? {}),
      klecxStatus: outcome.status,
      ...(outcome.code ? { klecxCode: outcome.code } : {}),
      ...(outcome.klecxRequestId
        ? { klecxRequestId: outcome.klecxRequestId }
        : {}),
      idempotencyKey: write.idempotencyKey,
    },
    // A refusal by Klecx (4xx) is "refused"; no answer or a 5xx is "error".
    result: outcome.ok
      ? "ok"
      : outcome.status !== null && outcome.status < 500
        ? "refused"
        : "error",
    requestId: actor.requestId,
    ip: actor.ip,
  });
}
