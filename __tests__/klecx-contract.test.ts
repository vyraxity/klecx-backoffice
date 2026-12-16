import { randomUUID } from "node:crypto";
import { checkKlecxContract } from "@/lib/klecx/contract";
import { KLECX_ROUTES } from "@/lib/klecx/routes";
import { klecxMetaSchema, type KlecxMeta } from "@/lib/schemas/klecx/meta";
import { isPermission } from "@/lib/permissions/catalog";
import recorded from "@/lib/klecx/recorded-meta.json";

/**
 * Guide Step 2.2: the contract with Klecx, checked against a **recorded**
 * `GET /api/v1/admin/meta` (`lib/klecx/recorded-meta.json`, see its
 * `recordedFrom`). It fails if Klecx names a permission the catalog doesn't
 * have, or no longer serves a route the backoffice calls with the same
 * permission.
 *
 * Against a live Klecx (optional; the `klecx-contract` CI job): set
 * KLECX_CONTRACT_LIVE=true with KLECX_API_URL, KLECX_AUDIENCE,
 * BACKOFFICE_SIGNING_KEY and BACKOFFICE_KEY_ID for that environment.
 *
 * To re-record after a Klecx admin route changes: run the live mode with
 * KLECX_CONTRACT_RECORD=true (it rewrites the file), or copy Klecx's
 * `server/admin/routes.ts` and `lib/admin/permissions.ts` into it by hand.
 */

const live = process.env.KLECX_CONTRACT_LIVE === "true";
const LIVE_META_TIMEOUT_MS = 30_000;

async function liveMeta(): Promise<KlecxMeta> {
  const { resetEnvForTests } = await import("@/server/env");
  resetEnvForTests();
  const { createKlecxClient } = await import("@/server/klecx/client");
  const requestId = `contract-${randomUUID().slice(0, 8)}`;
  const client = createKlecxClient(
    {
      id: "contract-test",
      sessionId: "",
      requestId,
      ip: null,
      access: {
        adminId: "contract-test",
        permissions: new Set(),
        roleKeys: [],
        isOwner: false,
        isAdminRole: false,
        creditAdjustLimit: null,
        creditAdjustDailyLimit: null,
      },
    },
    {
      adminId: "contract-test",
      email: "contract-test@backoffice.invalid",
      permissions: [],
      requestId,
    }
  );
  if (client.config?.mode !== "live")
    throw new Error("KLECX_CONTRACT_LIVE needs the four Klecx variables");
  const meta = await client.get("/api/v1/admin/meta", klecxMetaSchema);
  if (process.env.KLECX_CONTRACT_RECORD === "true") {
    const fs = await import("node:fs");
    const file = `${process.cwd()}/lib/klecx/recorded-meta.json`;
    const recordedFrom = `${client.config.audience} @ ${meta.version ?? "unknown commit"} (${new Date().toISOString().slice(0, 10)})`;
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          recordedFrom,
          meta: { ...meta, environment: "klecx-local", version: null },
        },
        null,
        2
      ) + "\n"
    );
  }
  return meta;
}

describe(`Klecx contract (${live ? "live meta" : "recorded meta"})`, () => {
  let meta: KlecxMeta;
  // The client waits up to KLECX_TIMEOUT_MS (10 s) and retries a GET once, so
  // a preview Klecx that is cold-starting or redeploying can take ~20 s to
  // answer: Jest's default 5 s hook timeout failed the live job before the
  // client's own timeout could. 30 s covers both attempts.
  beforeAll(async () => {
    meta = live ? await liveMeta() : klecxMetaSchema.parse(recorded.meta);
  }, LIVE_META_TIMEOUT_MS);

  it("every permission Klecx knows is in the catalog", () => {
    expect(meta.permissions.filter((p) => !isPermission(p))).toEqual([]);
  });

  it("every Klecx admin route needs a permission from the catalog (or none)", () => {
    const unknown = meta.routes.filter(
      (r) => r.permission !== null && !isPermission(r.permission)
    );
    expect(unknown).toEqual([]);
  });

  it("Klecx serves every route the backoffice calls, with the same permission", () => {
    const result = checkKlecxContract(
      meta,
      live ? { expectedAudience: process.env.KLECX_AUDIENCE } : {}
    );
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe("checkKlecxContract() reports what's wrong", () => {
  const base = () => klecxMetaSchema.parse(structuredClone(recorded.meta));

  it("a permission the catalog doesn't have (in the list or on a route)", () => {
    const meta = base();
    meta.permissions.push("users.teleport");
    meta.routes.push({
      method: "POST",
      path: "/api/v1/admin/users/:id/teleport",
      permission: "users.teleport",
    });
    const r = checkKlecxContract(meta);
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(2);
    expect(r.problems.join(" ")).toContain('"users.teleport"');
  });

  it("a route the backoffice calls is missing, or needs another permission", () => {
    const meta = base();
    meta.routes = meta.routes.filter((x) => x.path !== "/api/v1/admin/metrics");
    meta.routes.find(
      (x) => x.path === "/api/v1/admin/features" && x.method === "GET"
    )!.permission = "features.manage";
    const r = checkKlecxContract(meta);
    expect(r.problems).toEqual([
      'Klecx\'s GET /api/v1/admin/features needs "features.manage"; the backoffice expects "features.read".',
      "Klecx doesn't serve GET /api/v1/admin/metrics, which the backoffice calls.",
    ]);
  });

  it("another environment than the one this backoffice manages", () => {
    const meta = { ...base(), environment: "klecx-production" };
    const r = checkKlecxContract(meta, { expectedAudience: "klecx-preview" });
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toContain('"klecx-production"');
  });

  it("catalog permissions Klecx doesn't know yet are listed, not a failure", () => {
    const meta = base();
    meta.permissions = meta.permissions.filter((p) => p !== "speech.manage");
    const r = checkKlecxContract(meta);
    expect(r.ok).toBe(true);
    expect(r.notYetInKlecx).toEqual(["speech.manage"]);
  });

  it("KLECX_ROUTES names only catalog permissions", () => {
    for (const r of KLECX_ROUTES)
      if (r.permission) expect(isPermission(r.permission)).toBe(true);
  });
});
