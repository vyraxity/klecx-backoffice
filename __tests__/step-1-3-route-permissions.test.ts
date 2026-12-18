import fs from "node:fs";
import path from "node:path";
import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { signedInStaff, staff } from "@/test-utils/actors";
import { CookieJar } from "@/test-utils/auth";
import { resetMemoryLimits } from "@/server/rate-limit";
import { CRON_ROUTES, ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { isPermission } from "@/lib/permissions/catalog";
import { Refused, type Actor } from "@/server/authz/permissions";
import {
  disableAdmin,
  enableAdmin,
  endAdminSessions,
  inviteAdmin,
  reissueInvitation,
  resetAdminTwoFactor,
  sendAdminPasswordLink,
  revokeInvitation,
  setAdminRoles,
} from "@/server/services/admins";
import { createCustomRole, updateCustomRole } from "@/server/services/roles";
import { decideApproval, requestApproval } from "@/server/services/approvals";
import {
  cancelOwnershipOffer,
  offerOwnership,
} from "@/server/services/ownership";
import { setFeatureSwitch } from "@/server/services/features";
import { deleteSpeechCacheEntry } from "@/server/services/speech-cache";
import { GET as exportAudit } from "@/app/api/audit/export/route";

/**
 * Guide Step 1.3: "each screen/route refuses an admin without the permission
 * (a table-driven test listing every route with its permission, failing for a
 * route without one)".
 */

const ROOT = process.cwd();

function walk(dir: string, file: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, file) : e.name === file ? [p] : [];
  });
}

/** app/(console)/admins/[id]/page.tsx → /admins/[id] */
function urlOf(file: string) {
  const rel = path
    .relative(path.join(ROOT, "app"), path.dirname(file))
    .split(path.sep);
  const parts = rel.filter((s) => !(s.startsWith("(") && s.endsWith(")")));
  return "/" + parts.join("/");
}

const consolePages = walk(path.join(ROOT, "app", "(console)"), "page.tsx");
const allApiRoutes = walk(path.join(ROOT, "app", "api"), "route.ts");
// Scheduled jobs (Step 3.4) are checked by their CRON_SECRET instead (below).
const cronRoutes = allApiRoutes.filter((f) => CRON_ROUTES.includes(urlOf(f)));
const apiRoutes = allApiRoutes.filter((f) => !CRON_ROUTES.includes(urlOf(f)));
const actionFiles = walk(path.join(ROOT, "app", "(console)"), "actions.ts");

describe("every console page and API route is in ROUTE_PERMISSIONS and checks it", () => {
  it("finds the pages", () => {
    expect(consolePages.length).toBeGreaterThanOrEqual(9);
  });

  it("lists only known permissions, and only files that exist", () => {
    const urls = new Set([...consolePages, ...apiRoutes].map(urlOf));
    for (const [url, perm] of Object.entries(ROUTE_PERMISSIONS)) {
      expect(urls.has(url)).toBe(true);
      const perms =
        perm === null ? [] : typeof perm === "string" ? [perm] : perm;
      for (const p of perms) expect(isPermission(p)).toBe(true);
    }
  });

  it.each(consolePages.map((f) => [urlOf(f), f]))("page %s", (url, file) => {
    expect(Object.keys(ROUTE_PERMISSIONS)).toContain(url);
    const perm = ROUTE_PERMISSIONS[url];
    const src = fs.readFileSync(file, "utf8");
    if (perm === undefined)
      throw new Error(`${url} isn't in ROUTE_PERMISSIONS`);
    if (perm === null) {
      expect(src).toMatch(/requireAdmin\(\)|requirePermission\(null\)/);
    } else {
      const arg =
        typeof perm === "string"
          ? `"${perm}"`
          : `[${perm.map((p) => `"${p}"`).join(", ")}]`;
      expect(src).toContain(`requirePermission(${arg})`);
    }
  });

  it.each(apiRoutes.map((f) => [urlOf(f), f]))("API route %s", (url, file) => {
    expect(Object.keys(ROUTE_PERMISSIONS)).toContain(url);
    const perm = ROUTE_PERMISSIONS[url];
    expect(typeof perm).toBe("string");
    expect(fs.readFileSync(file, "utf8")).toMatch(
      new RegExp(`requirePermissionForApi\\([^)]*"${perm}"\\)`)
    );
  });
});

describe("scheduled-job routes check CRON_SECRET", () => {
  it("lists only files that exist", () => {
    expect(cronRoutes.map(urlOf).sort()).toEqual([...CRON_ROUTES].sort());
  });
  it.each(cronRoutes.map((f) => [urlOf(f), f]))(
    "cron route %s",
    (_url, file) => {
      const src = fs.readFileSync(file, "utf8");
      expect(src).toMatch(
        /if \(!isCronAuthorized\(request\.headers\)\)\s*return/
      );
    }
  );
});

/** Console server actions: every one goes through `runAdminAction` (which builds the actor for a service). */
const ACTIONS_WITHOUT_SERVICE = new Set([
  "signOutAction",
  "keepAliveAction",
  "stepUpAction",
]);

describe("console server actions", () => {
  it.each(actionFiles.map((f) => [path.relative(ROOT, f), f]))(
    "%s",
    (_rel, file) => {
      const src = fs.readFileSync(file, "utf8");
      expect(src.startsWith('"use server"')).toBe(true);
      const fns = [
        ...src.matchAll(
          /export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g
        ),
      ];
      expect(fns.length).toBeGreaterThan(0);
      for (const [, name, body] of fns) {
        if (ACTIONS_WITHOUT_SERVICE.has(name!)) continue;
        expect(
          `${name}: ${body!.includes("runAdminAction(") ? "runAdminAction" : "missing"}`
        ).toBe(`${name}: runAdminAction`);
      }
    }
  );
});

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
});

afterAll(async () => {
  await db.$disconnect();
});

/** Every service write, with the permission it needs. */
const WRITES: [
  string,
  string,
  (actor: Actor, target: string) => Promise<unknown>,
][] = [
  [
    "inviteAdmin",
    "admins.manage",
    (a) =>
      inviteAdmin(a, {
        email: "new@example.com",
        roleIds: ["support"],
        reason: "r",
      }),
  ],
  ["revokeInvitation", "admins.manage", (a, t) => revokeInvitation(a, t, "r")],
  [
    "reissueInvitation (resend)",
    "admins.manage",
    (a, t) => reissueInvitation(a, t, "resend", "r"),
  ],
  [
    "reissueInvitation (renew)",
    "admins.manage",
    (a, t) => reissueInvitation(a, t, "renew", "r"),
  ],
  ["disableAdmin", "admins.manage", (a, t) => disableAdmin(a, t, "r")],
  ["enableAdmin", "admins.manage", (a, t) => enableAdmin(a, t, "r")],
  ["endAdminSessions", "admins.manage", (a, t) => endAdminSessions(a, t, "r")],
  ["resetAdminTwoFactor", "admins.manage", (a, t) => resetAdminTwoFactor(a, t, "r")],
  ["sendAdminPasswordLink", "admins.manage", (a, t) => sendAdminPasswordLink(a, t, "r")],
  [
    "setAdminRoles",
    "admins.manage",
    (a, t) => setAdminRoles(a, t, { roleIds: ["support"], reason: "r" }),
  ],
  [
    "createCustomRole",
    "admins.manage",
    (a) =>
      createCustomRole(a, {
        name: "X",
        permissions: ["users.read"],
        creditAdjustLimit: null,
        creditAdjustDailyLimit: null,
        reason: "r",
      }),
  ],
  [
    "updateCustomRole",
    "admins.manage",
    (a) =>
      updateCustomRole(a, "support", {
        name: "X",
        permissions: ["users.read"],
        creditAdjustLimit: null,
        creditAdjustDailyLimit: null,
        reason: "r",
      }),
  ],
  [
    "decideApproval",
    "approvals.decide",
    (a) =>
      decideApproval(a, {
        approvalId: "00000000-0000-7000-8000-000000000000",
        decision: "approve",
      }),
  ],
  [
    "requestApproval (IP reveal)",
    "users.ip.request",
    (a) =>
      requestApproval(a, {
        kind: "ip_reveal",
        targetUserId: "u1",
        payload: {},
        reason: "r",
      }),
  ],
  [
    "requestApproval (credits)",
    "credits.adjust",
    (a) =>
      requestApproval(a, {
        kind: "credit_adjustment",
        targetUserId: "u1",
        payload: { delta: 10 },
        reason: "r",
      }),
  ],
  [
    "offerOwnership",
    "ownership.transfer",
    (a, t) => offerOwnership(a, { toId: t, reason: "r" }),
  ],
  [
    "cancelOwnershipOffer",
    "ownership.transfer",
    (a) => cancelOwnershipOffer(a, "00000000-0000-7000-8000-000000000000"),
  ],
  [
    "setFeatureSwitch",
    "features.manage",
    (a) =>
      setFeatureSwitch(a, {
        key: "webSearch",
        enabled: false,
        reason: "testing permission check",
      }),
  ],
  [
    "deleteSpeechCacheEntry",
    "speech.manage",
    (a) =>
      deleteSpeechCacheEntry(a, {
        key: "a".repeat(64),
        reason: "testing permission check",
      }),
  ],
];

describe("services refuse an admin without the permission, and audit it", () => {
  it.each(WRITES)("%s needs %s", async (_name, perm, call) => {
    // Finance has none of these permissions; a target admin to act on.
    const { actor } = await staff(["finance"]);
    expect(actor.access.permissions.has(perm as never)).toBe(false);
    const { admin: target } = await staff(["operations"]);
    await expect(call(actor, target.id)).rejects.toMatchObject({
      code: "forbidden",
    });
    const row = await db.adminAuditLog.findFirst({
      where: { adminId: actor.id, result: "refused" },
    });
    expect(row).toMatchObject({ permission: perm });
  });

  it("a refusal is a Refused error, not a crash", async () => {
    const { actor } = await staff([]);
    await expect(disableAdmin(actor, "x", "r")).rejects.toBeInstanceOf(Refused);
  });
});

describe("GET /api/audit/export", () => {
  const req = (jar?: CookieJar) =>
    new Request("http://localhost:3200/api/audit/export", {
      headers: jar?.headers(),
    });

  it("401 signed out, 403 without admins.read, CSV with it (and the export is audited)", async () => {
    expect((await exportAudit(req())).status).toBe(401);
    const ops = await signedInStaff("ops@example.com", ["operations"]);
    const refused = await exportAudit(req(ops.jar));
    expect(refused.status).toBe(403);
    expect(
      await db.adminAuditLog.count({
        where: { adminId: ops.admin.id, result: "refused" },
      })
    ).toBe(1);

    const owner = await signedInStaff("owner@example.com", ["owner"]);
    const ok = await exportAudit(req(owner.jar));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/csv");
    expect(await ok.text()).toMatch(/^"id","created_at"/);
    expect(
      await db.adminAuditLog.count({
        where: { adminId: owner.admin.id, action: "audit_log.exported" },
      })
    ).toBe(1);
  });
});
