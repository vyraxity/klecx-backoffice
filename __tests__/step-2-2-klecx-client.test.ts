import { createPublicKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { decodeJwt, decodeProtectedHeader, jwtVerify } from "jose";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { parseEnv, resetEnvForTests } from "@/server/env";
import { getKlecxConfig } from "@/server/klecx/config";
import { bodyHash, signKlecxToken } from "@/server/klecx/token";
import {
  KlecxError,
  klecxFor,
  setKlecxTimeoutForTests,
  setKlecxTransportForTests,
} from "@/server/klecx/client";
import { fakeKlecx, recordedKlecxMeta } from "@/server/klecx/fake";
import { checkKlecxConnection } from "@/server/services/klecx-connection";
import { klecxMetaSchema } from "@/lib/schemas/klecx/meta";
import {
  klecxFeatureListSchema,
  klecxFeatureStateSchema,
} from "@/lib/schemas/klecx/features";
import { z } from "zod";

/** Guide Step 2.2: token signing, the typed client, the fake Klecx and the connection check. */

const BASE_ENV = {
  APP_ENV: "local",
  APP_URL: "http://localhost:3200",
  DATABASE_URL: "postgresql://postgres:postgres@localhost:55432/backoffice_ci",
  BETTER_AUTH_SECRET: "test-dummy-auth-secret-at-least-32-chars!",
};
const DEPLOYED = {
  RESEND_API_KEY: "re_dummy",
  EMAIL_FROM: "x@example.com",
  UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "dummy-token-123",
};

function testJwk(kid = "bo-local-test"): Record<string, string> {
  const { privateKey } = generateKeyPairSync("ed25519");
  return {
    ...(privateKey.export({ format: "jwk" }) as Record<string, string>),
    kid,
  };
}

function envError(vars: Record<string, string>): string {
  try {
    parseEnv({ ...BASE_ENV, ...vars });
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}

describe("environment", () => {
  const jwk = testJwk();
  const live = {
    KLECX_API_URL: "http://localhost:3000",
    KLECX_AUDIENCE: "klecx-local",
    BACKOFFICE_SIGNING_KEY: JSON.stringify(jwk),
    BACKOFFICE_KEY_ID: jwk.kid!,
  };

  it("accepts nothing (not configured), the four variables together, or the fake locally", () => {
    expect(envError({})).toBe("");
    expect(envError(live)).toBe("");
    expect(envError({ KLECX_FAKE: "true" })).toBe("");
  });

  it("refuses a partial set", () => {
    expect(envError({ KLECX_API_URL: "http://localhost:3000" })).toMatch(
      /BACKOFFICE_SIGNING_KEY: is required/
    );
  });

  it("refuses the fake on preview and production", () => {
    const msg = envError({
      ...DEPLOYED,
      APP_ENV: "preview",
      APP_URL: "https://bo.example.com",
      KLECX_FAKE: "true",
    });
    expect(msg).toMatch(/KLECX_FAKE: is refused when APP_ENV is preview/);
  });

  it("each backoffice manages only its own Klecx (audience matches APP_ENV), over https when deployed", () => {
    expect(envError({ ...live, KLECX_AUDIENCE: "klecx-production" })).toMatch(
      /KLECX_AUDIENCE: must be klecx-local/
    );
    const msg = envError({
      ...DEPLOYED,
      ...live,
      APP_ENV: "preview",
      APP_URL: "https://bo.example.com",
      KLECX_AUDIENCE: "klecx-preview",
    });
    expect(msg).toMatch(/KLECX_API_URL: must start with https:\/\//);
    expect(msg).not.toMatch(/KLECX_AUDIENCE/);
  });

  it("refuses a public key, a non-Ed25519 key, a kid mismatch, and never repeats the value", () => {
    const { x, kty, crv } = jwk;
    const pub = envError({
      ...live,
      BACKOFFICE_SIGNING_KEY: JSON.stringify({ kty, crv, x, kid: jwk.kid }),
    });
    expect(pub).toMatch(/must be the private key/);
    expect(pub).not.toContain(x);
    expect(
      envError({ ...live, BACKOFFICE_SIGNING_KEY: '{"kty":"RSA"}' })
    ).toMatch(/must be an Ed25519 key/);
    expect(envError({ ...live, BACKOFFICE_KEY_ID: "other-kid" })).toMatch(
      /different kid/
    );
    const bad = envError({
      ...live,
      BACKOFFICE_SIGNING_KEY: "not json secret-ish",
    });
    expect(bad).toMatch(/must be a JSON Web Key/);
    expect(bad).not.toContain("secret-ish");
  });
});

describe("signKlecxToken()", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const config = {
    audience: "klecx-preview" as const,
    keyId: "bo-preview-1",
    privateKey,
  };
  const caller = {
    adminId: "adm_1",
    email: "staff@example.com",
    permissions: ["users.read", "features.read", "users.read"],
    requestId: "req-123",
  };

  it("carries Klecx's contract: EdDSA + kid, iss/aud/sub, 60 s, the request, the admin's permissions", async () => {
    const token = await signKlecxToken(config, {
      caller,
      method: "get",
      pathWithQuery: "/api/v1/admin/alerts?limit=5",
      body: "",
    });
    expect(decodeProtectedHeader(token)).toMatchObject({
      alg: "EdDSA",
      kid: "bo-preview-1",
    });
    const { payload } = await jwtVerify(token, publicKey, {
      issuer: "klecx-backoffice",
      audience: "klecx-preview",
    });
    expect(payload).toMatchObject({
      sub: "adm_1",
      email: "staff@example.com",
      perms: ["features.read", "users.read"],
      htm: "GET",
      htu: "/api/v1/admin/alerts?limit=5",
      rid: "req-123",
    });
    expect(payload.exp! - payload.iat!).toBe(60);
    expect(payload.jti).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload.bh).toBeUndefined();
    expect(payload.reason).toBeUndefined();
  });

  it('writes always carry the body hash (of "" when empty) and the reason; jti is new each time', async () => {
    const a = decodeJwt(
      await signKlecxToken(config, {
        caller,
        method: "POST",
        pathWithQuery: "/x",
        body: "",
        reason: "  abuse report  ",
      })
    );
    const b = decodeJwt(
      await signKlecxToken(config, {
        caller,
        method: "PUT",
        pathWithQuery: "/x",
        body: '{"a":1}',
      })
    );
    expect(a.bh).toBe(bodyHash(""));
    expect(a.bh).toBe("47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU");
    expect(a.reason).toBe("abuse report");
    expect(b.bh).toBe(bodyHash('{"a":1}'));
    expect(a.jti).not.toBe(b.jti);
  });
});

describe("the Klecx client (against the fake Klecx)", () => {
  const saved = { ...process.env };
  beforeAll(() => {
    process.env.KLECX_FAKE = "true";
    resetEnvForTests();
  });
  afterAll(async () => {
    process.env = saved;
    resetEnvForTests();
    await db.$disconnect();
  });
  beforeEach(async () => {
    await resetDb();
    fakeKlecx.reset();
    setKlecxTimeoutForTests(null);
    setKlecxTransportForTests(null);
  });

  it("uses the fake with a throwaway key when no key is configured", () => {
    expect(getKlecxConfig()).toMatchObject({
      mode: "fake",
      audience: "klecx-local",
      keyId: "fake-local",
    });
  });

  it("GET: a signed request, Klecx's answer validated, both request ids shared", async () => {
    const { actor, admin } = await staff(["operations"]);
    const klecx = await klecxFor(actor);
    const features = await klecx.get(
      "/api/v1/admin/features",
      klecxFeatureListSchema
    );
    expect(features.map((f) => f.key)).toContain("ai");
    const [req] = fakeKlecx.requests;
    expect(req).toMatchObject({
      method: "GET",
      status: 200,
      requestId: actor.requestId,
      idempotencyKey: null,
    });
    expect(req!.claims).toMatchObject({
      sub: admin.id,
      email: admin.email,
      aud: "klecx-local",
    });
    // The admin's current permissions, from their roles.
    expect((req!.claims!.perms as string[]).sort()).toEqual(
      [...actor.access.permissions].sort()
    );
  });

  it("strips keys the schema doesn't list", async () => {
    const { actor } = await staff(["operations"]);
    const klecx = await klecxFor(actor);
    const narrow = z.array(z.object({ key: z.string() }));
    const features = await klecx.get("/api/v1/admin/features", narrow);
    expect(Object.keys(features[0]!)).toEqual(["key"]);
  });

  it("refuses before sending when the admin lacks the route's permission (and audits it)", async () => {
    const { actor } = await staff(["finance"]);
    const klecx = await klecxFor(actor);
    await expect(
      klecx.get("/api/v1/admin/features", klecxFeatureListSchema)
    ).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(
      await db.adminAuditLog.findFirst({
        where: { adminId: actor.id, result: "refused" },
      })
    ).toMatchObject({ permission: "features.read", action: "klecx.read" });
  });

  it("only calls listed admin routes", async () => {
    const { actor } = await staff(["owner"]);
    const klecx = await klecxFor(actor);
    await expect(klecx.get("/api/v1/admin/users", z.unknown())).rejects.toThrow(
      /isn't in KLECX_ROUTES/
    );
    await expect(klecx.get("/api/v1/users/me", z.unknown())).rejects.toThrow(
      /isn't an admin API path/
    );
    await expect(
      klecx.get("/api/v1/admin/../../evil", z.unknown())
    ).rejects.toThrow(/leaves the admin API|isn't in/);
  });

  it("maps Klecx's errors to KlecxError with both request ids (Klecx re-checks permissions)", async () => {
    const { actor } = await staff(["operations"]);
    const meta = recordedKlecxMeta();
    meta.routes.find(
      (r) => r.path === "/api/v1/admin/features" && r.method === "GET"
    )!.permission = "users.pii";
    fakeKlecx.setMeta(meta);
    const klecx = await klecxFor(actor);
    const err = await klecx
      .get("/api/v1/admin/features", klecxFeatureListSchema)
      .catch((e) => e);
    expect(err).toBeInstanceOf(KlecxError);
    expect(err.toView()).toEqual({
      status: 403,
      code: "admin_permission_missing",
      message: "Missing admin permission",
      requestId: actor.requestId,
      klecxRequestId: actor.requestId,
    });
  });

  it("a write: body hash, Idempotency-Key, reason; audited with its result; never retried", async () => {
    const { actor } = await staff(["operations"], { stepUp: true });
    const klecx = await klecxFor(actor);
    const idem = randomUUID();
    const state = await klecx.put(
      "/api/v1/admin/features/ai",
      { enabled: false, reason: "provider outage" },
      klecxFeatureStateSchema,
      {
        idempotencyKey: idem,
        reason: "provider outage",
        audit: {
          action: "feature.paused",
          targetType: "feature",
          targetId: "ai",
        },
      }
    );
    expect(state).toMatchObject({
      key: "ai",
      enabled: false,
      paused: { byAdminId: actor.id },
    });
    const [req] = fakeKlecx.requests;
    expect(req).toMatchObject({
      method: "PUT",
      idempotencyKey: idem,
      status: 200,
    });
    expect(req!.claims).toMatchObject({
      reason: "provider outage",
      bh: bodyHash('{"enabled":false,"reason":"provider outage"}'),
    });
    expect(
      await db.adminAuditLog.findFirst({ where: { action: "feature.paused" } })
    ).toMatchObject({
      result: "ok",
      permission: "features.manage",
      targetId: "ai",
      reason: "provider outage",
      requestId: actor.requestId,
      metadata: {
        klecxStatus: 200,
        klecxRequestId: actor.requestId,
        idempotencyKey: idem,
      },
    });

    fakeKlecx.failNext(503, "unavailable", "Down");
    const err = await klecx
      .put(
        "/api/v1/admin/features/ai",
        { enabled: true },
        klecxFeatureStateSchema,
        {
          idempotencyKey: randomUUID(),
          audit: {
            action: "feature.resumed",
            targetType: "feature",
            targetId: "ai",
          },
        }
      )
      .catch((e) => e);
    expect(err).toMatchObject({ status: 503, code: "unavailable" });
    expect(fakeKlecx.requests).toHaveLength(2); // not retried
    expect(
      await db.adminAuditLog.findFirst({ where: { action: "feature.resumed" } })
    ).toMatchObject({
      result: "error",
      metadata: expect.objectContaining({
        klecxStatus: 503,
        klecxCode: "unavailable",
      }),
    });

    await klecx
      .put(
        "/api/v1/admin/features/nope",
        { enabled: true },
        klecxFeatureStateSchema,
        {
          idempotencyKey: randomUUID(),
          audit: {
            action: "feature.resumed",
            targetType: "feature",
            targetId: "nope",
          },
        }
      )
      .catch(() => null);
    expect(
      await db.adminAuditLog.findFirst({ where: { targetId: "nope" } })
    ).toMatchObject({ result: "refused" });
  });

  it("GET is retried once (with a new token) after a 503", async () => {
    const { actor } = await staff(["operations"]);
    const klecx = await klecxFor(actor);
    fakeKlecx.failNext(503, "unavailable", "Down");
    const res = await klecx.request(
      "GET",
      "/api/v1/admin/features",
      klecxFeatureListSchema
    );
    expect(res.attempts).toBe(2);
    const [first, second] = fakeKlecx.requests;
    expect([first!.status, second!.status]).toEqual([503, 200]);
    expect(first!.claims!.jti).not.toBe(second!.claims!.jti);

    fakeKlecx.failNext(503);
    fakeKlecx.failNext(503);
    await expect(
      klecx.get("/api/v1/admin/features", klecxFeatureListSchema)
    ).rejects.toMatchObject({ status: 503 });
  });

  it("times out (and retries a GET once)", async () => {
    setKlecxTimeoutForTests(50);
    const { actor } = await staff(["operations"]);
    const klecx = await klecxFor(actor);
    fakeKlecx.hangNext(2);
    const err = await klecx
      .get("/api/v1/admin/features", klecxFeatureListSchema)
      .catch((e) => e);
    expect(err).toMatchObject({ code: "klecx_timeout", status: null });
    expect(fakeKlecx.requests).toHaveLength(2);
  });

  it("network errors and malformed answers", async () => {
    const { actor } = await staff(["operations"]);
    const klecx = await klecxFor(actor);
    setKlecxTransportForTests(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(
      klecx.get("/api/v1/admin/features", klecxFeatureListSchema)
    ).rejects.toMatchObject({
      code: "klecx_unreachable",
    });
    setKlecxTransportForTests(
      async () =>
        new Response("<html>Authentication required</html>", { status: 401 })
    );
    await expect(
      klecx.get("/api/v1/admin/features", klecxFeatureListSchema)
    ).rejects.toMatchObject({
      code: "klecx_bad_response",
      status: 401,
      message: expect.stringContaining("deployment protection"),
    });
    setKlecxTransportForTests(async () =>
      Response.json({ data: [{ key: 1 }] })
    );
    await expect(
      klecx.get("/api/v1/admin/features", klecxFeatureListSchema)
    ).rejects.toMatchObject({
      code: "klecx_bad_response",
      status: 200,
    });
  });

  it("the fake refuses tokens Klecx would refuse (wrong key, replayed, other path)", async () => {
    const { fakeKlecxFetch } = await import("@/server/klecx/fake");
    const { actor, admin } = await staff(["owner"]);
    const caller = {
      adminId: admin.id,
      email: admin.email,
      permissions: actor.access.permissions,
      requestId: "r",
    };
    const config = getKlecxConfig()!;
    const path = "/api/v1/admin/meta";
    const call = (token: string, p = path) =>
      fakeKlecxFetch(`http://klecx.fake${p}`, {
        headers: { authorization: `Backoffice ${token}` },
      });

    const good = await signKlecxToken(config, {
      caller,
      method: "GET",
      pathWithQuery: path,
      body: "",
    });
    expect((await call(good)).status).toBe(200);
    expect((await call(good)).status).toBe(401); // replayed jti
    const other = await signKlecxToken(config, {
      caller,
      method: "GET",
      pathWithQuery: "/api/v1/admin/features",
      body: "",
    });
    expect((await call(other)).status).toBe(401); // signed for another path
    const { privateKey } = generateKeyPairSync("ed25519");
    const forged = await signKlecxToken(
      { ...config, privateKey },
      { caller, method: "GET", pathWithQuery: path, body: "" }
    );
    expect((await call(forged)).status).toBe(401);
    const otherAud = await signKlecxToken(
      { ...config, audience: "klecx-production" },
      { caller, method: "GET", pathWithQuery: path, body: "" }
    );
    expect((await call(otherAud)).status).toBe(401);
  });

  it("a configured key is used by the fake too", async () => {
    const jwk = testJwk("bo-local-configured");
    process.env.BACKOFFICE_SIGNING_KEY = JSON.stringify(jwk);
    process.env.BACKOFFICE_KEY_ID = jwk.kid!;
    resetEnvForTests();
    try {
      const config = getKlecxConfig()!;
      expect(config.keyId).toBe("bo-local-configured");
      expect(
        createPublicKey(config.privateKey).export({ format: "jwk" })
      ).toMatchObject({ x: jwk.x });
      const { actor } = await staff(["owner"]);
      const meta = await (
        await klecxFor(actor)
      ).get("/api/v1/admin/meta", klecxMetaSchema);
      expect(meta.environment).toBe("klecx-local");
    } finally {
      delete process.env.BACKOFFICE_SIGNING_KEY;
      delete process.env.BACKOFFICE_KEY_ID;
      resetEnvForTests();
    }
  });

  describe("checkKlecxConnection() (Admin → Connection)", () => {
    it("needs settings.manage", async () => {
      const { actor } = await staff(["support"]);
      await expect(checkKlecxConnection(actor)).rejects.toMatchObject({
        code: "forbidden",
      });
      expect(fakeKlecx.requests).toHaveLength(0);
    });

    it("reports Klecx's environment, version, latency and a passing contract", async () => {
      const { actor } = await staff(["admin"]);
      const report = await checkKlecxConnection(actor);
      expect(report).toMatchObject({
        mode: "fake",
        audience: "klecx-local",
        klecx: { environment: "klecx-local", version: "fake", attempts: 1 },
        contract: { ok: true, problems: [] },
        error: null,
      });
      expect(report.klecx!.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it("reports a failed contract and a failed call", async () => {
      const { actor } = await staff(["admin"]);
      const meta = recordedKlecxMeta();
      meta.permissions.push("users.teleport");
      fakeKlecx.setMeta(meta);
      expect((await checkKlecxConnection(actor)).contract).toMatchObject({
        ok: false,
      });

      fakeKlecx.failNext(401, "admin_token_invalid", "Admin token invalid");
      const report = await checkKlecxConnection(actor);
      expect(report.klecx).toBeNull();
      expect(report.error).toMatchObject({
        status: 401,
        code: "admin_token_invalid",
        requestId: actor.requestId,
      });
    });

    it("says when nothing is configured", async () => {
      process.env.KLECX_FAKE = "false";
      resetEnvForTests();
      try {
        const { actor } = await staff(["admin"]);
        const report = await checkKlecxConnection(actor);
        expect(report).toMatchObject({
          mode: null,
          klecx: null,
          error: { code: "klecx_not_configured", status: null },
        });
      } finally {
        process.env.KLECX_FAKE = "true";
        resetEnvForTests();
      }
    });
  });
});
