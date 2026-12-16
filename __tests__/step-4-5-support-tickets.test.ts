import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx, DEMO_USER_ID } from "@/server/klecx/fake";
import {
  addTicketNote,
  editTicketNote,
  getSupportTicket,
  listSupportTickets,
  listTicketNotes,
  setSupportTicketStatus,
} from "@/server/services/support";
import { findKlecxRoute } from "@/lib/klecx/routes";
import { personTabsFor } from "@/lib/people/tabs";
import { navFor } from "@/lib/permissions/nav";
import { ROUTE_PERMISSIONS } from "@/lib/permissions/routes";
import { ticketAge } from "@/lib/support/tickets";
import { deleteNotesOfErasedAccounts } from "@/server/services/user-notes";
import { buildCsp } from "@/lib/security/headers";

/**
 * Guide Step 4.5 — support tickets: the inbox, one ticket, its status
 * (Klecx) and internal notes on it (this database), against the fake Klecx.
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

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("Step 4.5 — routes, navigation, tab", () => {
  it("lists the three Klecx routes with their permissions", () => {
    expect(findKlecxRoute("GET", "/api/v1/admin/support-tickets")?.permission).toBe("support.read");
    expect(findKlecxRoute("GET", "/api/v1/admin/support-tickets/t1")?.permission).toBe("support.read");
    expect(findKlecxRoute("PATCH", "/api/v1/admin/support-tickets/t1")?.permission).toBe("support.manage");
  });

  it("pages need support.read; the Inbox and the Support tab show only with it", () => {
    expect(ROUTE_PERMISSIONS["/support"]).toBe("support.read");
    expect(ROUTE_PERMISSIONS["/support/[ticketId]"]).toBe("support.read");
    expect(ROUTE_PERMISSIONS["/people/[userId]/support"]).toBe("support.read");
    const inbox = (perms: string[]) =>
      navFor(perms).flatMap((g) => g.items).some((i) => i.href === "/support");
    expect(inbox(["support.read"])).toBe(true);
    expect(inbox(["users.read"])).toBe(false);
    const tabs = personTabsFor("u1", ["users.read", "support.read", "costs.accounts"]).map((t) => t.tab);
    expect(tabs).toEqual(["overview", "costs", "support", "audit"]);
    expect(personTabsFor("u1", ["users.read"]).map((t) => t.tab)).not.toContain("support");
  });

  it("the CSP lets the ticket page show Klecx's signed screenshot links", () => {
    expect(buildCsp("n")).toMatch(/img-src [^;]*https:\/\/api\.cloudinary\.com/);
  });

  it("ticket age reads in minutes, hours, then days", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    expect(ticketAge("2026-12-16T11:30:00Z", now)).toBe("30 min");
    expect(ticketAge("2026-12-15T12:00:00Z", now)).toBe("24 h");
    expect(ticketAge("2026-12-12T12:00:00Z", now)).toBe("4 d");
  });
});

describe("Step 4.5 — inbox and ticket", () => {
  it("lists open tickets oldest first with counts; full emails with users.pii", async () => {
    const a = fakeKlecx.addTicket({ topic: "general", createdAt: hoursAgo(10), email: "first@example.com" });
    const b = fakeKlecx.addTicket({ topic: "general", createdAt: hoursAgo(2) });
    fakeKlecx.addTicket({ topic: "general", status: "RESOLVED", createdAt: hoursAgo(1) });
    const { actor } = await staff(["support"]);
    const res = await listSupportTickets(actor, { status: "OPEN", topic: "general" });
    expect(res.items.map((t) => t.id)).toEqual([a, b]);
    expect(res.counts).toEqual({ OPEN: 2, IN_PROGRESS: 0, RESOLVED: 1, CLOSED: 0 });
    expect(res.items[0]!.email).toBe("first@example.com");
    const req = fakeKlecx.requests.at(-1)!;
    expect(req.path).toContain("status=OPEN");
    expect(req.path).toContain("topic=general");
  });

  it("refuses without support.read before calling Klecx, audited", async () => {
    const { actor } = await staff(["operations"]);
    await expect(listSupportTickets(actor)).rejects.toMatchObject({ code: "forbidden" });
    await expect(getSupportTicket(actor, "tkt_demo_billing")).rejects.toMatchObject({ code: "forbidden" });
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(await db.adminAuditLog.count({ where: { adminId: actor.id, result: "refused", permission: "support.read" } })).toBe(2);
  });

  it("reads a ticket: message, screenshots, person and refund check", async () => {
    const { actor } = await staff(["support"]);
    const t = await getSupportTicket(actor, "tkt_demo_billing");
    expect(t.message).toContain("charged twice");
    expect(t.screenshots).toHaveLength(1);
    expect(t.person).toMatchObject({ id: DEMO_USER_ID, effectivePlan: "STANDARD" });
    expect(t.refund).toMatchObject({ eligible: true, rule: "renewal_7d" });
  });

  it("the person's tickets: filtered by their id", async () => {
    fakeKlecx.addTicket({ userId: "usr_other" });
    const { actor } = await staff(["support"]);
    const res = await listSupportTickets(actor, { userId: DEMO_USER_ID, order: "newest" });
    expect(res.items.map((t) => t.id)).toEqual(["tkt_demo_bug", "tkt_demo_billing"]);
    await expect(listSupportTickets(actor, { userId: "bad id!" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("an id that can't exist is refused without calling Klecx", async () => {
    const { actor } = await staff(["support"]);
    await expect(getSupportTicket(actor, "../users/x")).rejects.toMatchObject({ code: "not_found" });
    expect(fakeKlecx.requests).toHaveLength(0);
  });
});

describe("Step 4.5 — status", () => {
  it("changes the status in Klecx with an idempotency key; audited here", async () => {
    const id = fakeKlecx.addTicket({ userId: DEMO_USER_ID });
    const { actor } = await staff(["support"]);
    const res = await setSupportTicketStatus(actor, id, { status: "RESOLVED", idempotencyKey: "idem-1" });
    expect(res).toEqual({ id, status: "RESOLVED", previousStatus: "OPEN", changed: true });
    expect(fakeKlecx.ticket(id)?.status).toBe("RESOLVED");
    const req = fakeKlecx.requests.at(-1)!;
    expect(req).toMatchObject({ method: "PATCH", path: `/api/v1/admin/support-tickets/${id}`, idempotencyKey: "idem-1" });
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { adminId: actor.id, action: "support_ticket.status_changed" } });
    expect(row).toMatchObject({ result: "ok", targetType: "support_ticket", targetId: id, permission: "support.manage" });
  });

  it("needs support.manage and a known status", async () => {
    const id = fakeKlecx.addTicket();
    const { actor: reader } = await staff(["trust_safety"]);
    await expect(setSupportTicketStatus(reader, id, { status: "CLOSED" })).rejects.toMatchObject({ code: "forbidden" });
    const { actor } = await staff(["support"]);
    await expect(setSupportTicketStatus(actor, id, { status: "DONE" })).rejects.toMatchObject({ code: "invalid" });
    expect(fakeKlecx.requests).toHaveLength(0);
    expect(fakeKlecx.ticket(id)?.status).toBe("OPEN");
  });
});

describe("Step 4.5 — notes on a ticket", () => {
  it("adds a note (with the person's id), lists it, edits it; the audit has no text", async () => {
    const { actor } = await staff(["support"]);
    const { id } = await addTicketNote(actor, "tkt_demo_billing", "  Checked Creem: duplicate charge confirmed.  ");
    const row = await db.ticketNote.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ ticketId: "tkt_demo_billing", klecxUserId: DEMO_USER_ID, body: "Checked Creem: duplicate charge confirmed." });
    await editTicketNote(actor, id, "Refunded in Creem.");
    const notes = await listTicketNotes(actor, "tkt_demo_billing");
    expect(notes).toHaveLength(1);
    expect(notes![0]).toMatchObject({ body: "Refunded in Creem.", mine: true });
    expect(notes![0]!.editedAt).not.toBeNull();
    const audits = await db.adminAuditLog.findMany({ where: { adminId: actor.id, action: { startsWith: "ticket_note." } } });
    expect(audits.map((a) => a.action).sort()).toEqual(["ticket_note.created", "ticket_note.edited"]);
    expect(JSON.stringify(audits)).not.toContain("Creem");
  });

  it("a signed-out ticket's note has no person; an unknown ticket gets none", async () => {
    const { actor } = await staff(["support"]);
    const { id } = await addTicketNote(actor, "tkt_demo_signed_out", "Asked them to write from the account address.");
    expect((await db.ticketNote.findUniqueOrThrow({ where: { id } })).klecxUserId).toBeNull();
    await expect(addTicketNote(actor, "tkt_missing", "Note")).rejects.toMatchObject({ status: 404 });
    expect(await db.ticketNote.count({ where: { ticketId: "tkt_missing" } })).toBe(0);
  });

  it("readers see notes but can't write; only the author edits; empty and long notes are refused", async () => {
    const { actor: author } = await staff(["support"]);
    const { actor: other } = await staff(["support"]);
    const { actor: reader } = await staff(["trust_safety"]);
    const { actor: none } = await staff(["operations"]);
    const { id } = await addTicketNote(author, "tkt_demo_bug", "Reproduced on Android.");
    expect(await listTicketNotes(reader, "tkt_demo_bug")).toHaveLength(1);
    expect(await listTicketNotes(none, "tkt_demo_bug")).toBeNull();
    await expect(addTicketNote(reader, "tkt_demo_bug", "x")).rejects.toMatchObject({ code: "forbidden" });
    await expect(editTicketNote(other, id, "Changed")).rejects.toMatchObject({ code: "forbidden" });
    await expect(addTicketNote(author, "tkt_demo_bug", "   ")).rejects.toMatchObject({ code: "invalid" });
    await expect(addTicketNote(author, "tkt_demo_bug", "x".repeat(5001))).rejects.toMatchObject({ code: "invalid" });
  });

  it("erasing the account (Step 4.4's clean-up) deletes the person's ticket notes, audited with the count", async () => {
    const { actor } = await staff(["support"]);
    await addTicketNote(actor, "tkt_demo_billing", "First note.");
    await addTicketNote(actor, "tkt_demo_bug", "Second note.");
    const { id: anon } = await addTicketNote(actor, "tkt_demo_signed_out", "Signed-out note.");
    const deleted = await deleteNotesOfErasedAccounts([DEMO_USER_ID], { adminId: null, requestId: "job-test" });
    expect(deleted).toBe(2);
    expect(await db.ticketNote.count({ where: { klecxUserId: DEMO_USER_ID } })).toBe(0);
    expect(await db.ticketNote.findUnique({ where: { id: anon } })).not.toBeNull();
    const row = await db.adminAuditLog.findFirstOrThrow({ where: { action: "user_note.erased", targetId: DEMO_USER_ID } });
    expect(row.metadata).toMatchObject({ notesDeleted: 0, ticketNotesDeleted: 2 });
  });
});
