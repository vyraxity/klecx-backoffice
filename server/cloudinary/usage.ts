import "server-only";
import { z } from "zod";
import { getEnv } from "@/server/env";

/**
 * Cloudinary's Admin API usage endpoint (guide Step 3.4, owner 2026-11-30:
 * "yes, with a separate read-only key"): `GET
 * https://api.cloudinary.com/v1_1/<cloud name>/usage` with HTTP Basic auth
 * (API key : API secret). Only these three `CLOUDINARY_USAGE_*` variables are
 * used, never Klecx's upload credentials.
 *
 * The answer is read leniently: on credit-based plans the sections carry
 * `credits_usage` and a top-level `credits` block; on older plans `usage`,
 * `limit` and `used_percent`. Every field is optional; what's missing is null.
 */

const section = z
  .object({
    usage: z.number().optional(),
    credits_usage: z.number().optional(),
    limit: z.number().optional(),
  })
  .partial()
  .optional()
  .catch(undefined);

export const cloudinaryUsageSchema = z.object({
  plan: z.string().max(100).optional().catch(undefined),
  credits: z
    .object({ usage: z.number().optional(), limit: z.number().optional() })
    .partial()
    .optional()
    .catch(undefined),
  storage: section,
  bandwidth: section,
  transformations: section,
  objects: section,
});

export type CloudinaryUsage = {
  plan: string | null;
  creditsUsed: number | null;
  creditsLimit: number | null;
  storageBytes: bigint | null;
  bandwidthBytes: bigint | null;
  transformations: bigint | null;
  objects: bigint | null;
};

const big = (n: number | undefined) =>
  n === undefined || !Number.isFinite(n) ? null : BigInt(Math.round(n));

export function parseCloudinaryUsage(raw: unknown): CloudinaryUsage {
  const u = cloudinaryUsageSchema.parse(raw ?? {});
  return {
    plan: u.plan ?? null,
    creditsUsed: u.credits?.usage ?? null,
    creditsLimit: u.credits?.limit ?? null,
    storageBytes: big(u.storage?.usage),
    bandwidthBytes: big(u.bandwidth?.usage),
    transformations: big(u.transformations?.usage),
    objects: big(u.objects?.usage),
  };
}

export function cloudinaryUsageConfigured(): boolean {
  return Boolean(getEnv().CLOUDINARY_USAGE_CLOUD_NAME);
}

export type CloudinaryFetch = (
  url: string,
  init: RequestInit
) => Promise<Response>;

let fetchOverride: CloudinaryFetch | null = null;
/** Tests: answer instead of Cloudinary (null = the real network). */
export function setCloudinaryFetchForTests(f: CloudinaryFetch | null) {
  fetchOverride = f;
}

export class CloudinaryUsageError extends Error {
  constructor(
    readonly code:
      "not_configured" | "unreachable" | "refused" | "bad_response",
    readonly status: number | null = null
  ) {
    super(code);
    this.name = "CloudinaryUsageError";
  }
}

/** Reads today's usage. Throws `CloudinaryUsageError` (never with the secret in it). */
export async function fetchCloudinaryUsage(): Promise<CloudinaryUsage> {
  const env = getEnv();
  const cloud = env.CLOUDINARY_USAGE_CLOUD_NAME;
  const key = env.CLOUDINARY_USAGE_API_KEY;
  const secret = env.CLOUDINARY_USAGE_API_SECRET;
  if (!cloud || !key || !secret)
    throw new CloudinaryUsageError("not_configured");
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/usage`;
  const doFetch = fetchOverride ?? fetch;
  let res: Response;
  try {
    res = await doFetch(url, {
      method: "GET",
      headers: {
        authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    throw new CloudinaryUsageError("unreachable");
  }
  if (res.status === 401 || res.status === 403)
    throw new CloudinaryUsageError("refused", res.status);
  if (!res.ok) throw new CloudinaryUsageError("bad_response", res.status);
  try {
    return parseCloudinaryUsage(await res.json());
  } catch {
    throw new CloudinaryUsageError("bad_response", res.status);
  }
}
