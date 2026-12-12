import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { KlecxError } from "@/server/klecx/client";
import {
  listReservedUsernames,
  runAccountAction,
} from "@/server/services/account-actions";
import { getPerson } from "@/server/services/people";
import {
  ACCOUNT_ACTION_KINDS,
  ACCOUNT_ACTIONS,
  accountActionsFor,
  type AccountActionState,
} from "@/lib/people/account-actions";
import { BUILT_IN_ROLES } from "@/lib/permissions/catalog";
import { KLECX_ROUTES } from "@/lib/klecx/routes";

/**
 * Guide Step 4.2 — account actions on a Klecx person, tested against the
 * in-process fake Klecx: each action only with its permission (refusals
 * audited, nothing sent), step-up for `users.security`, a reason always, the
 * identity-check note for the two-factor reset, the idempotency key and
 * reason signed into Klecx's token, and both apps' history.
 */

const savedFake = process.env.KLECX_FAKE;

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

const writes = () => fakeKlecx.requests.filter((r) => r.method === "POST");

describe("Step 4.2 — the menu's rules (pure)", () => {
  const base: AccountActionState = {
    deleted: false,
    suspended: false,
    creditsFrozen: false,
    hasCreditAccount: true,
    twoFactorEnabled: true,
    activeSessions: 2,
    usernameChangeCount: 1,
  };
  const all = ACCOUNT_ACTION_KINDS.map((k) => ACCOUNT_ACTIONS[k].permission);

  it("shows each action only with its permission", () => {
    expect(accountActionsFor([], base)).toEqual([]);
    expect(accountActionsFor(["users.moderate"], base).map((a) => a.kind)).toEqual([
      "suspend",
      "freeze_credits",
    ]);
    expect(accountActionsFor(["users.security"], base).map((a) => a.kind)).toEqual([
      "reset_two_factor",
      "revoke_sessions",
    ]);
    expect(accountActionsFor(["users.profile"], base).map((a) => a.kind)).toEqual([
      "reset_username_limit",
      "rename_username",
    ]);
  });

  it("follows the person's state", () => {
    const kinds = (s: Partial<AccountActionState>) =>
      accountActionsFor(all, { ...base, ...s }).map((a) => a.kind);
    expect(kinds({ suspended: true, creditsFrozen: true })).toEqual(
      expect.arrayContaining(["unsuspend", "unfreeze_credits"])
    );
    expect(kinds({ suspended: true })).not.toContain("suspend");
    expect(kinds({ twoFactorEnabled: false, activeSessions: 0 })).not.toEqual(
      expect.arrayContaining(["reset_two_factor"])
    );
    expect(kinds({ activeSessions: 0 })).not.toContain("revoke_sessions");
    expect(kinds({ usernameChangeCount: 0 })).not.toContain("reset_username_limit");
    // An older Klecx without the count: the reset stays offered.
    expect(kinds({ usernameChangeCount: undefined })).toContain("reset_username_limit");
    expect(kinds({ deleted: true })).not.toEqual(
      expect.arrayContaining(["suspend", "rename_username", "reset_username_limit"])
    );
    expect(kinds({ hasCreditAccount: false })).not.toContain("freeze_credits");
  });

  it("asks for step-up exactly for users.security (guide A3)", () => {
    for (const k of ACCOUNT_ACTION_KINDS) {
      expect(ACCOUNT_ACTIONS[k].stepUp).toBe(ACCOUNT_ACTIONS[k].permission === "users.security");
    }
  });

  it("every action's Klecx route is listed with the same permission", () => {
    const paths: Record<string, string> = {
      suspend: "suspend",
      unsuspend: "unsuspend",
      freeze_credits: "freeze-credits",
      unfreeze_credits: "unfreeze-credits",
      reset_username_limit: "reset-username-limit",
      rename_username: "rename-username",
      reset_two_factor: "reset-two-factor",
      revoke_sessions: "revoke-sessions",
    };
    for (const k of ACCOUNT_ACTION_KINDS) {
      const route = KLECX_ROUTES.find(
        (r) => r.method === "POST" && r.path === `/api/v1/admin/users/:id/${paths[k]}`
      );
      expect(route?.permission).toBe(ACCOUNT_ACTIONS[k].permission);
    }
  });

  it("Support can rename and reset two-factor but not suspend; Trust & Safety the reverse", () => {
    const perms = (key: string) => BUILT_IN_ROLES.find((r) => r.key === key)!.permissions;
    const support = perms("support");
    const ts = perms("trust_safety");
    expect(support).toEqual(expect.arrayContaining(["users.profile", "users.security"]));
    expect(support).not.toContain("users.moderate");
    expect(ts).toContain("users.moderate");
    expect(ts).not.toContain("users.security");
  });
});

describe("Step 4.2 — permissions", () => {
  it("refuses each action without its permission, audits the refusal and sends nothing", async () => {
    const userId = fakeKlecx.addUser();
    const { actor } = await staff(["finance"]);
    for (const k of ACCOUNT_ACTION_KINDS) {
      const extra =
        k === "rename_username"
          ? { username: "new_name" }
          : k === "reset_two_factor"
            ? { identityCheck: "Matched the billing email" }
            : {};
      await expect(
        runAccountAction(actor, { kind: k, userId, reason: "testing", ...extra } as never)
      ).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(
      await db.adminAuditLog.count({ where: { adminId: actor.id, result: "refused" } })
    ).toBe(ACCOUNT_ACTION_KINDS.length);
  });

  it("users.security actions need a fresh step-up code", async () => {
    const userId = fakeKlecx.addUser({ detail: { state: { ...stateOn() } } as never });
    const { actor } = await staff(["support"], { stepUp: false });
    await expect(
      runAccountAction(actor, { kind: "revoke_sessions", userId, reason: "takeover report" })
    ).rejects.toMatchObject({ code: "step_up_required" });
    await expect(
      runAccountAction(actor, {
        kind: "reset_two_factor",
        userId,
        reason: "lost phone",
        identityCheck: "Wrote from the account's address",
      })
    ).rejects.toMatchObject({ code: "step_up_required" });
    expect(fakeKlecx.requests).toHaveLength(0);
    // Profile actions don't need it.
    await expect(
      runAccountAction(actor, { kind: "reset_username_limit", userId, reason: "ticket 7" })
    ).resolves.toMatchObject({ kind: "reset_username_limit" });
  });
});

function stateOn() {
  return {
    deletedAt: null,
    deletion: null,
    suspendedAt: null,
    suspendedReason: null,
    creditsFrozenAt: null,
    creditsFrozenReason: null,
    twoFactorEnabled: true,
    twoFactorLockedUntil: null,
    usernameChangeCount: 1,
  };
}

describe("Step 4.2 — actions", () => {
  it("suspends with frozen credits, then unsuspends and unfreezes; both histories show it", async () => {
    const userId = fakeKlecx.addUser();
    const { actor, admin } = await staff(["trust_safety"]);
    await expect(
      runAccountAction(actor, { kind: "suspend", userId, reason: " ", freezeCredits: true })
    ).rejects.toMatchObject({ code: "invalid" });

    const r = await runAccountAction(actor, {
      kind: "suspend",
      userId,
      reason: "Card testing (report 12)",
      freezeCredits: true,
      idempotencyKey: "idem-suspend-1",
    });
    expect(r.message).toBe("Account suspended and credits frozen.");
    const sent = writes()[0]!;
    expect(sent).toMatchObject({
      path: `/api/v1/admin/users/${userId}/suspend`,
      idempotencyKey: "idem-suspend-1",
      status: 200,
    });
    expect(sent.claims).toMatchObject({ reason: "Card testing (report 12)", sub: admin.id });

    let person = await getPerson(actor, userId);
    expect(person.state.suspendedAt).not.toBeNull();
    expect(person.state.creditsFrozenAt).not.toBeNull();
    expect(person.recentAudit[0]).toMatchObject({
      action: "ADMIN_SUSPEND_USER",
      adminId: admin.id,
      reason: "Card testing (report 12)",
    });

    await runAccountAction(actor, { kind: "unsuspend", userId, reason: "Appeal accepted" });
    await runAccountAction(actor, { kind: "unfreeze_credits", userId, reason: "Appeal accepted" });
    person = await getPerson(actor, userId);
    expect(person.state.suspendedAt).toBeNull();
    expect(person.state.creditsFrozenAt).toBeNull();

    const rows = await db.adminAuditLog.findMany({
      where: { adminId: admin.id, targetType: "user", targetId: userId, result: "ok", action: { not: "user.viewed" } },
      orderBy: { id: "asc" },
    });
    expect(rows.map((x) => x.action)).toEqual([
      "user.suspended",
      "user.unsuspended",
      "user.credits_unfrozen",
    ]);
    expect(rows[0]).toMatchObject({ permission: "users.moderate", reason: "Card testing (report 12)" });
  });

  it("freezes credits on their own", async () => {
    const userId = fakeKlecx.addUser();
    const { actor } = await staff(["trust_safety"]);
    await runAccountAction(actor, { kind: "freeze_credits", userId, reason: "Chargeback pending" });
    expect((await getPerson(actor, userId)).state.creditsFrozenReason).toBe("Chargeback pending");
  });

  it("resets the username limit and renames a username (validated, then Klecx's refusals shown)", async () => {
    const userId = fakeKlecx.addUser({ detail: { profile: { name: "A", email: "a@example.com", emailMasked: false, username: "all" } } as never });
    fakeKlecx.addUser({ detail: { profile: { name: "B", email: "b@example.com", emailMasked: false, username: "taken_name" } } as never });
    const { actor } = await staff(["support"]);

    await runAccountAction(actor, { kind: "reset_username_limit", userId, reason: "Ticket 9" });
    expect((await getPerson(actor, userId)).state.usernameChangeCount).toBe(0);

    await expect(
      runAccountAction(actor, { kind: "rename_username", userId, reason: "Ticket 9", username: "1bad" })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(writes().filter((w) => w.path.endsWith("/rename-username"))).toHaveLength(0);

    await expect(
      runAccountAction(actor, { kind: "rename_username", userId, reason: "Ticket 9", username: "taken_name" })
    ).rejects.toBeInstanceOf(KlecxError);
    await expect(
      runAccountAction(actor, { kind: "rename_username", userId, reason: "Ticket 9", username: "everyone" })
    ).rejects.toMatchObject({ code: "invalid_username" });

    const r = await runAccountAction(actor, {
      kind: "rename_username",
      userId,
      reason: "Ticket 9",
      username: "@Ada_Lagos",
    });
    expect(r.message).toBe("Username changed from @all to @ada_lagos. The person was emailed.");
    expect((await getPerson(actor, userId)).profile.username).toBe("ada_lagos");
    // A Klecx refusal is audited here as refused.
    expect(
      await db.adminAuditLog.count({ where: { action: "user.username_renamed", result: "refused" } })
    ).toBe(2);
  });

  it("resets two-factor only with the identity-check note, and ends all sessions", async () => {
    const userId = fakeKlecx.addUser({
      detail: { state: stateOn(), account: { emailVerified: true, role: "USER", lastSignInAt: null, activeSessions: 3 } } as never,
    });
    const { actor } = await staff(["support"]);
    await expect(
      runAccountAction(actor, { kind: "reset_two_factor", userId, reason: "Lost phone", identityCheck: "ok" })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(writes()).toHaveLength(0);

    const r = await runAccountAction(actor, {
      kind: "reset_two_factor",
      userId,
      reason: "Lost phone",
      identityCheck: "Video call; confirmed plan and last payment date",
    });
    expect(r.message).toBe("Two-factor removed. The person was emailed.");
    expect(writes()[0]!.claims).toMatchObject({ reason: "Lost phone" });
    expect((await getPerson(actor, userId)).state.twoFactorEnabled).toBe(false);
    // The note goes to Klecx only: never into this app's audit metadata.
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { action: "user.two_factor_reset", result: "ok" } });
    expect(JSON.stringify(row.metadata)).not.toContain("Video call");

    const s = await runAccountAction(actor, { kind: "revoke_sessions", userId, reason: "Takeover report" });
    expect(s.message).toBe("3 sessions ended.");
    expect((await getPerson(actor, userId)).account.activeSessions).toBe(0);
  });

  it("an unknown id is refused before anything is sent", async () => {
    const { actor } = await staff(["trust_safety"]);
    await expect(
      runAccountAction(actor, { kind: "suspend", userId: "../meta", reason: "x reason" })
    ).rejects.toMatchObject({ code: "not_found" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("Step 4.2 — reserved usernames", () => {
  it("lists accounts on a reserved name (users.read) and refuses others", async () => {
    const id = fakeKlecx.addUser({ detail: { profile: { name: "T", email: "t@example.com", emailMasked: false, username: "team" } } as never });
    fakeKlecx.addUser();
    const { actor } = await staff(["operations"]);
    const res = await listReservedUsernames(actor);
    expect(res.items).toEqual([expect.objectContaining({ id, reservedName: "team" })]);

    const { actor: finance } = await staff(["finance"]);
    await expect(listReservedUsernames(finance)).rejects.toMatchObject({ code: "forbidden" });
  });
});
