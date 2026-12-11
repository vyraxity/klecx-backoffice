import "server-only";
import { authorize, type Actor } from "@/server/authz/permissions";
import {
  KlecxError,
  klecxFor,
  type KlecxErrorView,
} from "@/server/klecx/client";
import { checkKlecxContract, type ContractResult } from "@/lib/klecx/contract";
import { klecxMetaSchema } from "@/lib/schemas/klecx/meta";

/**
 * Admin → Connection (Step 2.2, `settings.manage`): which Klecx this backoffice
 * talks to, whether a signed call reaches it, its version, the call's latency
 * and the contract check against its `GET /api/v1/admin/meta`.
 */
export type ConnectionReport = {
  mode: "live" | "fake" | null;
  /** Where calls go (null when not configured). */
  apiUrl: string | null;
  audience: string | null;
  keyId: string | null;
  checkedAt: string;
  /** Klecx's answer to `meta`, when it came. */
  klecx: {
    environment: string;
    version: string | null;
    latencyMs: number;
    attempts: number;
  } | null;
  contract: ContractResult | null;
  error: KlecxErrorView | null;
};

export async function checkKlecxConnection(
  actor: Actor
): Promise<ConnectionReport> {
  await authorize(actor, "settings.manage", {
    action: "klecx.connection_checked",
  });
  const klecx = await klecxFor(actor);
  const config = klecx.config;
  const base = {
    mode: config?.mode ?? null,
    apiUrl: config?.baseUrl ?? null,
    audience: config?.audience ?? null,
    keyId: config?.keyId ?? null,
    checkedAt: new Date().toISOString(),
  };
  try {
    const res = await klecx.request(
      "GET",
      "/api/v1/admin/meta",
      klecxMetaSchema
    );
    return {
      ...base,
      klecx: {
        environment: res.data.environment,
        version: res.data.version,
        latencyMs: res.ms,
        attempts: res.attempts,
      },
      contract: checkKlecxContract(res.data, {
        expectedAudience: config?.audience,
      }),
      error: null,
    };
  } catch (err) {
    if (err instanceof KlecxError)
      return { ...base, klecx: null, contract: null, error: err.toView() };
    throw err;
  }
}
