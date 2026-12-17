import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { KlecxError } from "@/server/klecx/client";
import { Refused } from "@/server/authz/permissions";
import {
  addBlockedDomain,
  listBlockedDomains,
  removeBlockedDomain,
} from "@/server/services/blocked-domains";
import {
  normalizeBlockedDomain,
  testEmailAgainstBlockedDomains,
} from "@/lib/people/blocked-domains";
import { navFor } from "@/lib/permissions/nav";
import { BUILT_IN_ROLES } from "@/lib/permissions/catalog";

/**
 * Guide Step 4.7 — People → Blocked domains (`ADMIN_CONSOLE.md` §10):
 * - Domain normalization and address-testing helper (exact, subdomain, built-in
 *   vs admin list, non-matching suffix, invalid inputs).
 * - Navigation shows "Blocked domains" under People only with `signups.manage`.
 * - Service refuses admins without `signups.manage` (audited `refused`, nothing
 *   sent to Klecx) and allows Trust & Safety / Owner / Admin.
 * - List, add (with reason + idempotency key + audit) and remove work end to
 *   end against `fakeKlecx` and surface Klecx's duplicate/built-in/missing errors.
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

describe("Step 4.7 — domain normalization and address tester", () => {
  it("normalizes valid domains and rejects full emails or invalid hosts", () => {
    expect(normalizeBlockedDomain("  Throwaway.Example  ")).toBe(
      "throwaway.example"
    );
    expect(normalizeBlockedDomain("sub.mail-host.co.uk")).toBe(
      "sub.mail-host.co.uk"
    );
    expect(normalizeBlockedDomain("user@example.com")).toBeNull();
    expect(normalizeBlockedDomain("localhost")).toBeNull();
    expect(normalizeBlockedDomain("https://example.com")).toBeNull();
    expect(normalizeBlockedDomain("a..b.com")).toBeNull();
    expect(normalizeBlockedDomain("127.0.0.1")).toBeNull();
  });

  it("tests addresses against both built-in and admin lists including subdomains", () => {
    const admin = ["throwaway.example"];
    const builtIn = ["mailinator.com", "yopmail.com"];

    expect(testEmailAgainstBlockedDomains("", admin, builtIn)).toEqual({
      kind: "empty",
    });
    expect(
      testEmailAgainstBlockedDomains("not-a-domain", admin, builtIn)
    ).toEqual({ kind: "invalid" });

    expect(
      testEmailAgainstBlockedDomains("user@mailinator.com", admin, builtIn)
    ).toEqual({
      kind: "blocked",
      domain: "mailinator.com",
      source: "builtin",
      matchedDomain: "mailinator.com",
    });
    expect(
      testEmailAgainstBlockedDomains("user@inbox.YOPMAIL.com", admin, builtIn)
    ).toEqual({
      kind: "blocked",
      domain: "inbox.yopmail.com",
      source: "builtin",
      matchedDomain: "yopmail.com",
    });
    expect(
      testEmailAgainstBlockedDomains(
        "user@sub.throwaway.example",
        admin,
        builtIn
      )
    ).toEqual({
      kind: "blocked",
      domain: "sub.throwaway.example",
      source: "admin",
      matchedDomain: "throwaway.example",
    });
    expect(
      testEmailAgainstBlockedDomains(
        "user@notthrowaway.example",
        admin,
        builtIn
      )
    ).toEqual({
      kind: "allowed",
      domain: "notthrowaway.example",
    });
    expect(
      testEmailAgainstBlockedDomains("someone@gmail.com", admin, builtIn)
    ).toEqual({
      kind: "allowed",
      domain: "gmail.com",
    });
  });

  it("shows Blocked domains under People only when the admin holds signups.manage", () => {
    const trustNav = navFor(
      BUILT_IN_ROLES.find((r) => r.key === "trust_safety")!.permissions
    );
    const peopleTrust = trustNav.find((g) => g.group === "People");
    expect(peopleTrust?.items.map((i) => i.href)).toContain(
      "/people/blocked-domains"
    );

    const supportNav = navFor(
      BUILT_IN_ROLES.find((r) => r.key === "support")!.permissions
    );
    const peopleSupport = supportNav.find((g) => g.group === "People");
    expect(peopleSupport?.items.map((i) => i.href)).not.toContain(
      "/people/blocked-domains"
    );
  });
});

describe("Step 4.7 — permissions and Klecx integration", () => {
  it("refuses admins without signups.manage before calling Klecx and audits the refusal", async () => {
    const support = await staff(["support"]);

    await expect(listBlockedDomains(support.actor)).rejects.toBeInstanceOf(
      Refused
    );
    await expect(
      addBlockedDomain(support.actor, {
        domain: "spam.example",
        reason: "Abuse wave",
      })
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      removeBlockedDomain(support.actor, {
        domain: "spam.example",
        reason: "False positive",
      })
    ).rejects.toBeInstanceOf(Refused);

    expect(fakeKlecx.requests).toHaveLength(0);
    const refusals = await db.adminAuditLog.findMany({
      where: { adminId: support.admin.id, result: "refused" },
    });
    expect(refusals).toHaveLength(3);
  });

  it("lists, adds and removes blocked domains with Trust & Safety and writes audit rows", async () => {
    const trust = await staff(["trust_safety"]);

    const initial = await listBlockedDomains(trust.actor);
    expect(initial.builtIn).toContain("mailinator.com");
    expect(initial.items.some((i) => i.domain === "spam-demo.invalid")).toBe(
      true
    );

    // Add a new domain
    const added = await addBlockedDomain(trust.actor, {
      domain: "  Abuse-Inbox.Example ",
      reason: "Mass free-credit sign-ups",
      idempotencyKey: "idem-add-1",
    });
    expect(added.domain).toBe("abuse-inbox.example");

    // Staff email is resolved from the backoffice DB on list
    const afterAdd = await listBlockedDomains(trust.actor);
    const row = afterAdd.items.find((i) => i.domain === "abuse-inbox.example");
    expect(row).toMatchObject({
      domain: "abuse-inbox.example",
      reason: "Mass free-credit sign-ups",
      addedByAdminId: trust.admin.id,
      addedByEmail: trust.admin.email,
    });
    expect(row?.addedByName).toBeTruthy();

    // Duplicate add → KlecxError 409
    await expect(
      addBlockedDomain(trust.actor, {
        domain: "abuse-inbox.example",
        reason: "Duplicate attempt",
      })
    ).rejects.toMatchObject({
      status: 409,
      code: "domain_already_blocked",
    });

    // Built-in add → KlecxError 409
    await expect(
      addBlockedDomain(trust.actor, {
        domain: "mailinator.com",
        reason: "Already built in",
      })
    ).rejects.toBeInstanceOf(KlecxError);

    // A subdomain of a blocked or built-in domain is already blocked → 409 (review fix)
    await expect(
      addBlockedDomain(trust.actor, {
        domain: "mail.abuse-inbox.example",
        reason: "Covered by its parent",
      })
    ).rejects.toMatchObject({ status: 409, code: "domain_already_blocked" });
    await expect(
      addBlockedDomain(trust.actor, {
        domain: "inbox.mailinator.com",
        reason: "Covered by the built-in list",
      })
    ).rejects.toMatchObject({ status: 409, code: "domain_already_built_in" });

    // Remove the domain
    const removed = await removeBlockedDomain(trust.actor, {
      domain: "abuse-inbox.example",
      reason: "False positive report",
      idempotencyKey: "idem-rem-1",
    });
    expect(removed.domain).toBe("abuse-inbox.example");

    const afterRemove = await listBlockedDomains(trust.actor);
    expect(
      afterRemove.items.some((i) => i.domain === "abuse-inbox.example")
    ).toBe(false);

    // Removing again → 404 domain_not_found
    await expect(
      removeBlockedDomain(trust.actor, {
        domain: "abuse-inbox.example",
        reason: "Already removed",
      })
    ).rejects.toMatchObject({
      status: 404,
      code: "domain_not_found",
    });

    // Verify backoffice audit rows for add and remove
    const auditRows = await db.adminAuditLog.findMany({
      where: {
        adminId: trust.admin.id,
        action: { in: ["blocked_domain.added", "blocked_domain.removed"] },
        result: "ok",
      },
      orderBy: { createdAt: "asc" },
    });
    expect(auditRows.map((r) => [r.action, r.targetId, r.reason])).toEqual([
      [
        "blocked_domain.added",
        "abuse-inbox.example",
        "Mass free-credit sign-ups",
      ],
      [
        "blocked_domain.removed",
        "abuse-inbox.example",
        "False positive report",
      ],
    ]);
  });

  it("validates domain and reason before calling Klecx", async () => {
    const trust = await staff(["trust_safety"]);
    await expect(
      addBlockedDomain(trust.actor, {
        domain: "person@example.com",
        reason: "Valid reason",
      })
    ).rejects.toBeInstanceOf(Refused);
    await expect(
      addBlockedDomain(trust.actor, {
        domain: "example.invalid",
        reason: "no",
      })
    ).rejects.toBeInstanceOf(Refused);
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});
