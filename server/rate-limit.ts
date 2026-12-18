import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getEnv } from "@/server/env";

/**
 * Sign-in and step-up rate limits (guide Steps 1.2, 1.3): per IP and per email, so neither a
 * single address trying many accounts nor many addresses trying one account
 * get far. Upstash on preview and production (shared by every instance);
 * in memory locally and under Jest. Keys are prefixed
 * `backoffice:<APP_ENV>:` so the backoffice can share one Upstash database with
 * Klecx (whose keys start with `klecx:`), and preview and production never
 * count each other's attempts.
 */
export const LIMITS = {
  /** Password attempts from one IP address. */
  "signin:ip": { max: 20, windowSeconds: 10 * 60 },
  /** Password attempts for one email address. */
  "signin:email": { max: 5, windowSeconds: 10 * 60 },
  /** Two-factor codes from one IP address (the plugin also locks after repeated failures). */
  "2fa:ip": { max: 10, windowSeconds: 10 * 60 },
  /** Invitation acceptances (setting a password) from one IP address. */
  "invitation:ip": { max: 10, windowSeconds: 60 * 60 },
  /** Invitation emails resent or renewed for one invited account. */
  "invitation:resend": { max: 5, windowSeconds: 60 * 60 },
  /** Password links sent for one staff account (Admins → Send a new password link). */
  "password_link:send": { max: 5, windowSeconds: 60 * 60 },
  /** New passwords set with a password link, from one IP address. */
  "password_link:ip": { max: 10, windowSeconds: 60 * 60 },
  /** Step-up codes (a fresh two-factor code before a high-impact action), per admin. */
  "stepup:admin": { max: 5, windowSeconds: 10 * 60 },
} as const;

export type LimitName = keyof typeof LIMITS;

export type LimitResult = { ok: true } | { ok: false; retryAfterSeconds: number };

type Limiter = (name: LimitName, key: string) => Promise<LimitResult>;

const memory = new Map<string, { count: number; resetAt: number }>();

const memoryLimiter: Limiter = async (name, key) => {
  const { max, windowSeconds } = LIMITS[name];
  const now = Date.now();
  const id = `${name}:${key}`;
  const entry = memory.get(id);
  if (!entry || entry.resetAt <= now) {
    memory.set(id, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { ok: true };
  }
  entry.count += 1;
  if (entry.count <= max) return { ok: true };
  return { ok: false, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
};

/** Clears the in-memory counters (tests). */
export function resetMemoryLimits() {
  memory.clear();
}

let upstash: Map<LimitName, Ratelimit> | undefined;

function upstashLimiter(url: string, token: string, appEnv: string): Limiter {
  const redis = new Redis({ url, token });
  upstash ??= new Map(
    (Object.keys(LIMITS) as LimitName[]).map((name) => [
      name,
      new Ratelimit({
        redis,
        prefix: `backoffice:${appEnv}:rl:${name}`,
        limiter: Ratelimit.fixedWindow(LIMITS[name].max, `${LIMITS[name].windowSeconds} s`),
        analytics: false,
      }),
    ])
  );
  return async (name, key) => {
    const res = await upstash!.get(name)!.limit(key);
    if (res.success) return { ok: true };
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((res.reset - Date.now()) / 1000)) };
  };
}

/** Counts one attempt against `name` for `key`. */
export async function consume(name: LimitName, key: string): Promise<LimitResult> {
  const env = getEnv();
  if (process.env.NODE_ENV !== "test" && env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    return upstashLimiter(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN, env.APP_ENV)(name, key);
  }
  return memoryLimiter(name, key);
}

/**
 * The caller's IP address. On Vercel, `x-real-ip` / the first `x-forwarded-for`
 * entry are set by Vercel's edge, not the browser. Locally there's no proxy, so
 * everyone shares the "local" bucket.
 */
export function clientIp(headers: Headers): string {
  if (getEnv().APP_ENV === "local") return "local";
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}
