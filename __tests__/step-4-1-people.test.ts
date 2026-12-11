import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { klecxFor } from "@/server/klecx/client";
import { decideApproval } from "@/server/services/approvals";
import {
  getIpRevealState,
  getPerson,
  getPersonCosts,
  getPersonHistory,
  getSignInIps,
  requestIpReveal,
  searchPeople,
} from "@/server/services/people";
import {
  addUserNote,
  editUserNote,
  listUserNotes,
} from "@/server/services/user-notes";
import { klecxSignInIpsSchema } from "@/lib/schemas/klecx/users";
import { personTabsFor, PERSON_TAB_REGISTRY } from "@/lib/people/tabs";
import { findKlecxRoute, KLECX_ROUTES } from "@/lib/klecx/routes";
import { navFor } from "@/lib/permissions/nav";
import type { KlecxAuditEntry } from "@/lib/schemas/klecx/users";

/**
 * Guide Step 4.1: find a person, the account page (Overview, Costs, History),
 * internal notes and the four-eyes IP reveal — against the fake Klecx.
 */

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
});

function entry(i: number, at: Date): KlecxAuditEntry {
  return {
    id: `k${String(i).padStart(3, "0")}`,
    createdAt: at.toISOString(),
    action: `klecx.action_${i}`,
    actorType: "USER",
    actorUserId: "u1",
    adminId: null,
    adminEmail: null,
    targetId: null,
    reason: null,
    ids: {},
  };
}

function seedPerson(overrides: Parameters<typeof fakeKlecx.addUser>[0] = {}) {
  return fakeKlecx.addUser({
    id: "usr_jane",
    detail: {
      profile: {
        name: "Jane Doe",
        email: "jane@gmail.com",
        emailMasked: false,
        username: "jane",
      },
      subscription: {
        plan: "LITE",
        interval: "month",
        status: "ACTIVE",
        currentPeriodStart: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        providerCustomerId: "cust_123",
        providerSubscriptionId: "sub_123",
        lastEventAt: null,
      },
      effectivePlan: "LITE",
    },
    sessions: [
      {
        ipAddress: "198.51.100.7",
        userAgent: "UA",
        deviceLabel: "Chrome on macOS",
        country: "NG",
        client: "web",
        createdAt: new Date().toISOString(),
        lastActiveAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        active: true,
      },
    ],
    ...overrides,
  });
}

describe("routes and navigation", () => {
  it("lists users/search before users/:id, so 'search' is never read as an id", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/users/search")?.path).toBe(
      "/api/v1/admin/users/search"
    );
    expect(findKlecxRoute("GET", "/api/v1/admin/users/abc")?.path).toBe(
      "/api/v1/admin/users/:id"
    );
    const sign = KLECX_ROUTES.find((r) => r.path.endsWith("/sign-in-ips"));
    expect(sign?.permission).toBe("users.ip.request");
  });

  it("People appears in the nav only with users.read", () => {
    const items = (perms: string[]) =>
      navFor(perms).flatMap((g) => g.items.map((i) => i.href));
    expect(items(["users.read"])).toContain("/people");
    expect(items(["costs.read"])).not.toContain("/people");
  });

  it("the tab registry is filtered by permission and ordered", () => {
    expect(
      personTabsFor("u1", ["users.read"]).map((t) => [t.tab, t.href])
    ).toEqual([
      ["overview", "/people/u1"],
      ["audit", "/people/u1/audit"],
    ]);
    expect(personTabsFor("u1", ["costs.accounts"]).map((t) => t.tab)).toEqual([
      "costs",
    ]);
    const orders = PERSON_TAB_REGISTRY.map((t) => t.order);
    expect(new Set(orders).size).toBe(orders.length);
  });
});

describe("search", () => {
  it("finds by email, Creem ids and username; empty query asks nothing", async () => {
    seedPerson();
    const { actor } = await staff(["support"]);
    for (const q of [
      "jane@gmail.com",
      "cust_123",
      "sub_123",
      "@jane",
      "usr_jane",
    ]) {
      const res = await searchPeople(actor, q);
      expect(res.items.map((i) => i.id)).toEqual(["usr_jane"]);
    }
    const before = fakeKlecx.requests.length;
    expect(await searchPeople(actor, "   ")).toEqual({
      items: [],
      truncated: false,
    });
    expect(fakeKlecx.requests.length).toBe(before);
  });

  it("without users.pii: masked email, no username, no prefix search", async () => {
    seedPerson();
    const { actor } = await staff(["operations"]);
    const exact = await searchPeople(actor, "jane@gmail.com");
    expect(exact.items[0]).toMatchObject({
      email: "j•••@g•••.com",
      emailMasked: true,
      username: null,
    });
    expect((await searchPeople(actor, "jan")).items).toEqual([]);
  });

  it("is refused (and audited) without users.read", async () => {
    const { actor } = await staff(["finance"]);
    await expect(searchPeople(actor, "x")).rejects.toMatchObject({
      code: "forbidden",
    });
    const row = await db.adminAuditLog.findFirst({
      where: { adminId: actor.id, action: "user.searched" },
    });
    expect(row?.result).toBe("refused");
  });
});

describe("the account page", () => {
  it("records user.viewed (no data) when the viewer sees personal details", async () => {
    seedPerson();
    const { actor } = await staff(["support"]);
    const p = await getPerson(actor, "usr_jane");
    expect(p.profile.email).toBe("jane@gmail.com");
    const rows = await db.adminAuditLog.findMany({
      where: { action: "user.viewed", targetId: "usr_jane" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      adminId: actor.id,
      result: "ok",
      metadata: null,
    });
  });

  it("without users.pii: masked, and no view row", async () => {
    seedPerson();
    const { actor } = await staff(["operations"]);
    const p = await getPerson(actor, "usr_jane");
    expect(p.profile).toEqual({
      name: null,
      email: "j•••@g•••.com",
      emailMasked: true,
      username: null,
    });
    expect(p.signInMethods).toBeNull();
    expect(
      await db.adminAuditLog.count({ where: { action: "user.viewed" } })
    ).toBe(0);
  });

  it("an unknown or malformed id is not found", async () => {
    const { actor } = await staff(["support"]);
    await expect(getPerson(actor, "usr_nobody")).rejects.toMatchObject({
      status: 404,
    });
    await expect(getPerson(actor, "../meta")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("the Costs tab needs costs.accounts", async () => {
    seedPerson();
    const finance = await staff(["finance"]);
    const costs = await getPersonCosts(finance.actor, "usr_jane", {
      from: "2026-12-01",
      to: "2026-12-10",
    });
    expect(costs.range).toEqual({
      from: "2026-12-01",
      to: "2026-12-10",
      days: 10,
    });
    const support = await staff(["support"]);
    await expect(
      getPersonCosts(support.actor, "usr_jane")
    ).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});

describe("history", () => {
  it("merges Klecx's audit and the backoffice's rows by date, across pages", async () => {
    const base = Date.now() - 1_000_000;
    // 60 Klecx rows, newest first, one per 10 s.
    const audit = Array.from({ length: 60 }, (_, i) =>
      entry(i, new Date(base - i * 10_000))
    );
    seedPerson({ audit });
    const { actor } = await staff(["support"]);
    // 5 backoffice rows interleaved with the Klecx ones.
    for (let i = 0; i < 5; i++) {
      await db.adminAuditLog.create({
        data: {
          adminId: actor.id,
          action: `bo.action_${i}`,
          targetType: "user",
          targetId: "usr_jane",
          result: "ok",
          createdAt: new Date(base - i * 100_000 - 5_000),
        },
      });
    }
    const seen: string[] = [];
    let cursor: { k?: string; b?: string } = {};
    for (let n = 0; n < 5; n++) {
      const page = await getPersonHistory(actor, "usr_jane", cursor);
      seen.push(...page.items.map((i) => i.entry.action));
      const times = page.items.map((i) => i.at);
      expect([...times].sort().reverse()).toEqual(times);
      if (!page.next) break;
      cursor = {
        ...(page.next.k !== null ? { k: page.next.k } : {}),
        ...(page.next.b !== null ? { b: page.next.b } : {}),
      };
    }
    expect(seen).toHaveLength(65);
    expect(new Set(seen).size).toBe(65);
  });
});

describe("internal notes", () => {
  it("support.manage writes and edits its own notes; support.read only reads; others see nothing", async () => {
    const writer = await staff(["support"]);
    const { id } = await addUserNote(
      writer.actor,
      "usr_jane",
      "  Called about refund  "
    );
    await editUserNote(writer.actor, id, "Called about the refund (resolved)");
    const notes = await listUserNotes(writer.actor, "usr_jane");
    expect(notes).toHaveLength(1);
    expect(notes![0]).toMatchObject({
      body: "Called about the refund (resolved)",
      mine: true,
    });
    expect(notes![0]!.editedAt).not.toBeNull();

    // The audit log records the note's id, never its text.
    const rows = await db.adminAuditLog.findMany({
      where: { action: { in: ["user_note.created", "user_note.edited"] } },
    });
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain("refund");

    const reader = await staff(["billing"]);
    expect((await listUserNotes(reader.actor, "usr_jane"))![0]!.mine).toBe(
      false
    );
    await expect(
      addUserNote(reader.actor, "usr_jane", "x")
    ).rejects.toMatchObject({
      code: "forbidden",
    });

    const other = await staff(["support"]);
    await expect(
      editUserNote(other.actor, id, "changed")
    ).rejects.toMatchObject({
      code: "forbidden",
    });

    const ops = await staff(["operations"]);
    expect(await listUserNotes(ops.actor, "usr_jane")).toBeNull();
  });

  it("refuses empty notes and never calls Klecx", async () => {
    const { actor } = await staff(["support"]);
    await expect(addUserNote(actor, "usr_jane", "   ")).rejects.toMatchObject({
      code: "invalid",
    });
    await addUserNote(actor, "usr_jane", "fine");
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("sign-in IPs (four eyes)", () => {
  it("hidden, requested, approved by an Admin, shown for an hour, then hidden", async () => {
    seedPerson();
    const requester = await staff(["admin"]);
    const approver = await staff(["owner"], { stepUp: true });

    expect(await getIpRevealState(requester.actor, "usr_jane")).toEqual({
      active: null,
      pending: null,
    });
    await expect(
      getSignInIps(requester.actor, "usr_jane")
    ).rejects.toMatchObject({
      code: "forbidden",
    });

    const req = await requestIpReveal(
      requester.actor,
      "usr_jane",
      "takeover check"
    );
    expect(
      (await getIpRevealState(requester.actor, "usr_jane"))!.pending?.id
    ).toBe(req.id);
    await expect(
      requestIpReveal(requester.actor, "usr_jane", "again")
    ).rejects.toMatchObject({ code: "conflict" });

    await decideApproval(approver.actor, {
      approvalId: req.id,
      decision: "approve",
    });
    const { ips, validUntil } = await getSignInIps(requester.actor, "usr_jane");
    expect(ips.items[0]!.ipAddress).toBe("198.51.100.7");
    expect(ips.approvalId).toBe(req.id);
    expect(validUntil.getTime() - Date.now()).toBeLessThanOrEqual(3_600_000);

    // The token carried the reveal for this person; both sides audited it.
    const call = fakeKlecx.requests.find((r) =>
      r.path.endsWith("/sign-in-ips")
    );
    expect(call?.claims).toMatchObject({
      ipSubject: "usr_jane",
      approvalId: req.id,
    });
    const row = await db.adminAuditLog.findFirst({
      where: { action: "user.ips_viewed", result: "ok" },
    });
    expect(row?.metadata).toMatchObject({ approvalId: req.id, sessions: 1 });

    // Only the requester sees them, not the approver.
    await expect(
      getSignInIps(approver.actor, "usr_jane")
    ).rejects.toMatchObject({
      code: "forbidden",
    });

    // An hour later it's hidden again.
    await db.approvalRequest.update({
      where: { id: req.id },
      data: { validUntil: new Date(Date.now() - 1000) },
    });
    expect(
      (await getIpRevealState(requester.actor, "usr_jane"))!.active
    ).toBeNull();
    await expect(
      getSignInIps(requester.actor, "usr_jane")
    ).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("the client signs a reveal only for its own person and route, while approved", async () => {
    seedPerson();
    fakeKlecx.addUser({ id: "usr_other" });
    const requester = await staff(["admin"]);
    const approver = await staff(["owner"], { stepUp: true });
    const req = await requestIpReveal(
      requester.actor,
      "usr_jane",
      "abuse report"
    );
    await decideApproval(approver.actor, {
      approvalId: req.id,
      decision: "approve",
    });
    const klecx = await klecxFor(requester.actor);
    // Another person's IPs under this approval: refused before sending.
    await expect(
      klecx.request(
        "GET",
        "/api/v1/admin/users/usr_other/sign-in-ips",
        klecxSignInIpsSchema,
        {
          ipReveal: { subject: "usr_other", approvalId: req.id },
        }
      )
    ).rejects.toMatchObject({ code: "forbidden" });
    // The right person but a made-up approval id: refused too.
    await expect(
      klecx.request(
        "GET",
        "/api/v1/admin/users/usr_jane/sign-in-ips",
        klecxSignInIpsSchema,
        {
          ipReveal: { subject: "usr_jane", approvalId: "made-up" },
        }
      )
    ).rejects.toMatchObject({ code: "forbidden" });
    // Without a reveal, Klecx (the fake) refuses.
    await expect(
      klecx.get(
        "/api/v1/admin/users/usr_jane/sign-in-ips",
        klecxSignInIpsSchema
      )
    ).rejects.toMatchObject({ status: 403, code: "ip_reveal_not_approved" });
    expect(
      fakeKlecx.requests.filter((r) => r.path.endsWith("/sign-in-ips"))
    ).toHaveLength(1);
  });

  it("is invisible without users.ip.request, and Support can't approve", async () => {
    const support = await staff(["support"]);
    expect(await getIpRevealState(support.actor, "usr_jane")).toBeNull();
    const requester = await staff(["admin"]);
    const req = await requestIpReveal(requester.actor, "usr_jane", "dispute");
    const other = await staff(["support", "billing"], { stepUp: true });
    await expect(
      decideApproval(other.actor, { approvalId: req.id, decision: "approve" })
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
