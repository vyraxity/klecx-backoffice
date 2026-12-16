import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { KlecxError, klecxForSystem } from "@/server/klecx/client";
import {
  listDeletions,
  listExports,
  parseDeletionFilters,
  runDeletionAction,
} from "@/server/services/deletions";
import { ERASED_NOTES_ACTION, runErasedNotesJob } from "@/server/jobs/erased-notes";
import { getPerson } from "@/server/services/people";
import { isRestorable } from "@/lib/people/deletions";
import { personTabsFor } from "@/lib/people/tabs";
import { navFor } from "@/lib/permissions/nav";
import { KLECX_ROUTES } from "@/lib/klecx/routes";
import { CRON_ROUTES, ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import type { KlecxDataExport } from "@/lib/schemas/klecx/deletions";
import vercel from "@/vercel.json";

/**
 * Guide Step 4.4 — deletions and data exports, against the in-process fake
 * Klecx: People → Deletions (list, restore with the identity check, erase now
 * with step-up, which also deletes this app's notes), the Exports tab (re-run,
 * allow one more) and the daily job that deletes notes about accounts Klecx
 * erased (audited as the system).
 */

const savedFake = process.env.KLECX_FAKE;
const DAY = 86_400_000;
const NOTE = "Replied from the account's email and confirmed the last invoice";

beforeEach(async () => {
  await resetDb();
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
  fakeKlecx.reset();
});

afterAll(async () => {
  if (savedFake === undefined) delete process.env.KLECX_FAKE;
  else process.env.KLECX_FAKE = savedFake;
  resetEnvForTests();
  await db.$disconnect();
});

function deletedState(opts: { purgeAfter?: number; purgedAt?: string | null } = {}) {
  const now = Date.now();
  return {
    deletedAt: new Date(now - DAY).toISOString(),
    deletion: {
      requestedAt: new Date(now - DAY).toISOString(),
      purgeAfter: new Date(opts.purgeAfter ?? now + 29 * DAY).toISOString(),
      purgedAt: opts.purgedAt ?? null,
    },
    suspendedAt: null,
    suspendedReason: null,
    creditsFrozenAt: null,
    creditsFrozenReason: null,
    twoFactorEnabled: false,
    twoFactorLockedUntil: null,
    usernameChangeCount: 0,
  };
}

const addDeleted = (opts?: Parameters<typeof deletedState>[0]) =>
  fakeKlecx.addUser({ detail: { state: deletedState(opts) } as never });

const writes = () => fakeKlecx.requests.filter((r) => r.method === "POST");

async function addNote(klecxUserId: string, adminId: string, body = "Called about billing") {
  return db.userNote.create({ data: { klecxUserId, adminId, body } });
}

describe("Step 4.4 — wiring", () => {
  it("lists the routes, pages, tab, nav item and cron job with their permissions", () => {
    const route = (m: string, p: string) => KLECX_ROUTES.find((r) => r.method === m && r.path === p)?.permission;
    expect(route("GET", "/api/v1/admin/deletions")).toBe("users.deletion");
    expect(route("POST", "/api/v1/admin/users/:id/restore")).toBe("users.deletion");
    expect(route("POST", "/api/v1/admin/users/:id/purge-deleted")).toBe("users.erase");
    expect(route("GET", "/api/v1/admin/users/purged")).toBe("users.read");
    expect(route("GET", "/api/v1/admin/users/:id/exports")).toBe("exports.manage");
    expect(route("POST", "/api/v1/admin/users/:id/exports/allow-extra")).toBe("exports.manage");
    expect(route("POST", "/api/v1/admin/exports/:id/rerun")).toBe("exports.manage");

    expect(ROUTE_PERMISSIONS["/people/deletions"]).toBe("users.deletion");
    expect(ROUTE_PERMISSIONS["/people/[userId]/exports"]).toBe("exports.manage");
    expect(personTabsFor("u1", ["users.read", "exports.manage"]).map((t) => t.tab)).toContain("exports");
    expect(personTabsFor("u1", ["users.read"]).map((t) => t.tab)).not.toContain("exports");
    expect(navFor(["users.read", "users.deletion"]).flatMap((g) => g.items.map((i) => i.href))).toContain("/people/deletions");
    expect(navFor(["users.read"]).flatMap((g) => g.items.map((i) => i.href))).not.toContain("/people/deletions");

    expect(CRON_ROUTES).toContain("/api/cron/erased-notes");
    expect(vercel.crons.map((c) => c.path)).toContain("/api/cron/erased-notes");
  });

  it("parses the list filters and offers Restore only while it can work", () => {
    expect(parseDeletionFilters({ status: "failed", cursor: "abc-1" })).toEqual({ status: "failed", cursor: "abc-1" });
    expect(parseDeletionFilters({ status: "nope", cursor: "bad cursor!" })).toEqual({});
    const base = {
      userId: "u",
      status: "pending" as const,
      requestedAt: new Date().toISOString(),
      purgeAfter: new Date(Date.now() + DAY).toISOString(),
      purgedAt: null,
      lastErrorCode: null,
      lastAttemptAt: null,
    };
    expect(isRestorable(base)).toBe(true);
    expect(isRestorable({ ...base, purgeAfter: new Date(Date.now() - 1000).toISOString() })).toBe(false);
    expect(isRestorable({ ...base, lastAttemptAt: new Date().toISOString() })).toBe(false);
    expect(isRestorable({ ...base, status: "failed", lastErrorCode: "x" })).toBe(false);
  });
});

describe("Step 4.4 — deletions", () => {
  it("lists deletions by status (users.deletion); refused without it, nothing sent", async () => {
    const pending = addDeleted();
    const failed = addDeleted({ purgeAfter: Date.now() - DAY });
    fakeKlecx.failErase(failed);
    const { actor } = await staff(["support"]);
    const all = await listDeletions(actor, {});
    expect(all.items.map((i) => i.userId)).toEqual(expect.arrayContaining([pending, failed]));
    const onlyFailed = await listDeletions(actor, { status: "failed" });
    expect(onlyFailed.items.map((i) => i.userId)).toEqual([failed]);
    expect(onlyFailed.items[0]).toMatchObject({ lastErrorCode: "storage_unavailable" });
    expect(fakeKlecx.requests.at(-1)?.path).toBe("/api/v1/admin/deletions?status=failed");

    const { actor: ops } = await staff(["operations"]);
    const before = fakeKlecx.requests.length;
    await expect(listDeletions(ops, {})).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(before);
  });

  it("restores with the identity check and a reason; both histories show it", async () => {
    const userId = addDeleted();
    const { actor, admin } = await staff(["support"]);
    await expect(
      runDeletionAction(actor, { kind: "restore", userId, reason: "called in", identityCheck: "short" })
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      runDeletionAction(actor, { kind: "restore", userId, reason: " ", identityCheck: NOTE })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(writes()).toHaveLength(0);

    const r = await runDeletionAction(actor, {
      kind: "restore",
      userId,
      reason: "Changed their mind (ticket 41)",
      identityCheck: NOTE,
      idempotencyKey: "idem-restore-1",
    });
    expect(r.message).toMatch(/restored/i);
    const sent = writes()[0]!;
    expect(sent).toMatchObject({ path: `/api/v1/admin/users/${userId}/restore`, idempotencyKey: "idem-restore-1", status: 200 });
    expect(sent.claims).toMatchObject({ reason: "Changed their mind (ticket 41)", sub: admin.id });
    // (The fake refuses a restore without a 10+ character identityCheck: it was sent.)

    const person = await getPerson(actor, userId);
    expect(person.state.deletedAt).toBeNull();
    expect(person.recentAudit[0]).toMatchObject({ action: "ADMIN_RESTORE_ACCOUNT", reason: "Changed their mind (ticket 41)" });
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { action: "user.restored", result: "ok" } });
    expect(row).toMatchObject({ adminId: admin.id, targetId: userId, reason: "Changed their mind (ticket 41)" });
    // The identity-check note stays in Klecx only.
    expect(JSON.stringify(row.metadata ?? {})).not.toContain("invoice");
  });

  it("Klecx's refusal (restore period over) comes back and is audited as refused", async () => {
    const userId = addDeleted({ purgeAfter: Date.now() - 1000 });
    const { actor } = await staff(["support"]);
    const err = await runDeletionAction(actor, { kind: "restore", userId, reason: "called in", identityCheck: NOTE }).catch((e) => e);
    expect(err).toBeInstanceOf(KlecxError);
    expect(err).toMatchObject({ code: "restore_window_over" });
    expect(await db.adminAuditLog.count({ where: { action: "user.restored", result: "refused" } })).toBe(1);
  });

  it("erase now needs users.erase and step-up, forces the erase and deletes this app's notes", async () => {
    const userId = addDeleted();
    const other = fakeKlecx.addUser();
    const { actor: support } = await staff(["support"]);
    await expect(runDeletionAction(support, { kind: "erase", userId, reason: "erasure request" })).rejects.toMatchObject({ code: "forbidden" });

    const { actor: noStepUp } = await staff(["admin"], { stepUp: false });
    await expect(runDeletionAction(noStepUp, { kind: "erase", userId, reason: "erasure request" })).rejects.toMatchObject({
      code: "step_up_required",
    });
    expect(writes()).toHaveLength(0);

    const { actor, admin } = await staff(["admin"]);
    await addNote(userId, admin.id);
    await addNote(userId, admin.id, "Second note");
    await addNote(other, admin.id);
    const r = await runDeletionAction(actor, { kind: "erase", userId, reason: "Verified erasure request (ticket 9)" });
    expect(r.message).toBe("Account erased. 2 internal notes were deleted.");
    // Before the erase date: the fake erases only with `force`, so it was sent.
    expect(writes()[0]).toMatchObject({ path: `/api/v1/admin/users/${userId}/purge-deleted`, status: 200 });
    expect(await db.userNote.count({ where: { klecxUserId: userId } })).toBe(0);
    expect(await db.userNote.count({ where: { klecxUserId: other } })).toBe(1);
    expect(await db.adminAuditLog.findFirst({ where: { action: "user_note.erased", targetId: userId } })).toMatchObject({
      adminId: admin.id,
      metadata: { notesDeleted: 2 },
    });
    expect(await db.adminAuditLog.findFirst({ where: { action: "user.erased", result: "ok" } })).toMatchObject({ targetId: userId });
  });
});

describe("Step 4.4 — exports", () => {
  const failedExport = (): KlecxDataExport => ({
    id: "exp_failed_1",
    status: "FAILED",
    bytes: null,
    filesIncluded: 0,
    filesSkipped: 0,
    errorCode: "build_failed",
    createdAt: new Date(Date.now() - 2 * DAY).toISOString(),
    finishedAt: new Date(Date.now() - 2 * DAY).toISOString(),
    expiresAt: null,
  });

  it("lists exports, reruns a failed one and allows one more (exports.manage)", async () => {
    const userId = fakeKlecx.addUser();
    fakeKlecx.setExports(userId, [failedExport()]);
    const { actor } = await staff(["support"]);
    const before = await listExports(actor, userId);
    expect(before).toMatchObject({ extraAllowed: false, nextAllowedAt: null });
    expect(before.exports[0]).toMatchObject({ id: "exp_failed_1", status: "FAILED" });

    const r = await runDeletionAction(actor, { kind: "rerun_export", userId, exportId: "exp_failed_1", reason: "Build failed overnight" });
    expect(r.message).toMatch(/built again/);
    expect(writes()[0]).toMatchObject({ path: "/api/v1/admin/exports/exp_failed_1/rerun", status: 200 });
    const after = await listExports(actor, userId);
    expect(after.exports[0]).toMatchObject({ status: "PENDING" });
    expect(after.nextAllowedAt).not.toBeNull();

    await runDeletionAction(actor, { kind: "allow_extra_export", userId, reason: "Asked for a second copy" });
    expect((await listExports(actor, userId)).extraAllowed).toBe(true);
    expect(await db.adminAuditLog.count({ where: { action: { in: ["user.export_rerun", "user.export_extra_allowed"] }, result: "ok" } })).toBe(2);

    const person = await getPerson(actor, userId);
    expect(person.recentAudit.map((a) => a.action)).toEqual(expect.arrayContaining(["ADMIN_RERUN_EXPORT", "ADMIN_ALLOW_EXTRA_EXPORT"]));
  });

  it("refuses without exports.manage, a bad export id, and a rerun Klecx refuses", async () => {
    const userId = fakeKlecx.addUser();
    fakeKlecx.setExports(userId, [{ ...failedExport(), id: "exp_ready", status: "READY" }]);
    const { actor: billing } = await staff(["billing"]);
    await expect(listExports(billing, userId)).rejects.toMatchObject({ code: "forbidden" });
    const { actor } = await staff(["support"]);
    await expect(
      runDeletionAction(actor, { kind: "rerun_export", userId, exportId: "../x", reason: "testing" })
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      runDeletionAction(actor, { kind: "rerun_export", userId, exportId: "exp_ready", reason: "testing" })
    ).rejects.toMatchObject({ code: "export_not_failed" });
  });
});

describe("Step 4.4 — the erased-notes job", () => {
  it("deletes notes about accounts Klecx erased, audited as the system, and resumes from its last run", async () => {
    const { admin } = await staff(["support"]);
    const erased = addDeleted({ purgedAt: new Date(Date.now() - 2 * 3_600_000).toISOString() });
    const waiting = addDeleted();
    await addNote(erased, admin.id);
    await addNote(waiting, admin.id);

    const first = await runErasedNotesJob({ requestId: "job-1" });
    expect(first).toEqual({ status: "ok", accounts: 1, notesDeleted: 1 });
    expect(await db.userNote.count({ where: { klecxUserId: erased } })).toBe(0);
    expect(await db.userNote.count({ where: { klecxUserId: waiting } })).toBe(1);
    expect(await db.adminAuditLog.findFirst({ where: { action: "user_note.erased", targetId: erased } })).toMatchObject({
      adminId: null,
      metadata: { notesDeleted: 1 },
    });
    const run = await db.adminAuditLog.findFirstOrThrow({ where: { action: ERASED_NOTES_ACTION } });
    expect(run).toMatchObject({ adminId: null, result: "ok" });
    const sentSince = new URL(`http://x${fakeKlecx.requests.at(-1)!.path}`).searchParams.get("since");
    expect(sentSince).toBe(new Date(0).toISOString());
    expect(fakeKlecx.requests.at(-1)!.claims).toMatchObject({ sub: "system", perms: ["users.read"] });

    // The next run starts a day before the last run's `until`.
    await runErasedNotesJob({ requestId: "job-2" });
    const nextSince = Date.parse(new URL(`http://x${fakeKlecx.requests.at(-1)!.path}`).searchParams.get("since")!);
    const until = Date.parse((run.metadata as { until: string }).until);
    expect(until - nextSince).toBe(DAY);
  });

  it("records a failed run without moving the starting point", async () => {
    fakeKlecx.failNext(500, "internal_error");
    const res = await runErasedNotesJob({ requestId: "job-err" });
    expect(res).toMatchObject({ status: "failed" });
    expect(await db.adminAuditLog.findFirst({ where: { action: ERASED_NOTES_ACTION } })).toMatchObject({ result: "error" });
  });

  it("the system client only reads, only what it was given", async () => {
    const client = klecxForSystem(["users.read"], "req-x");
    expect(() => client.get("/api/v1/admin/deletions", {} as never)).toThrow(/users.deletion/);
    expect("post" in client).toBe(false);
  });
});
