import { db } from "@/server/db/client";
import { resetDb } from "@/test-utils/db";
import { staff } from "@/test-utils/actors";
import { resetEnvForTests } from "@/server/env";
import { fakeKlecx } from "@/server/klecx/fake";
import { resetMemoryLimits } from "@/server/rate-limit";
import { navFor } from "@/lib/permissions/nav";
import { createCustomRole } from "@/server/services/roles";
import {
  deleteSpeechCacheEntry,
  listSpeechCache,
} from "@/server/services/speech-cache";
import {
  formatSpeechBytes,
  formatSpeechDuration,
  voiceDisplayLabel,
} from "@/lib/schemas/klecx/speech-cache";

/**
 * Step 6.5 — Operations → Read-aloud cache (`speech.manage`):
 * - Navigation shows Read-aloud cache only with `speech.manage`.
 * - `listSpeechCache` and `deleteSpeechCacheEntry` refuse staff without
 *   `speech.manage` and audit the refusal before contacting Klecx.
 * - Listing filters by diagnostic ID (`key`), voice, model and cursor, loads
 *   daily usage snapshot context when `costs.read` is also held, and still
 *   works for a custom role holding only `speech.manage`.
 * - Deleting requires a reason (3–500 chars), sends `Idempotency-Key` and the
 *   signed `reason` claim to Klecx, removes the entry in fake Klecx, updates
 *   totals, and writes an `admin_audit_log` row (`speech_cache.deleted`).
 */

const savedEnv = { ...process.env };

beforeAll(() => {
  process.env.KLECX_FAKE = "true";
  resetEnvForTests();
});

afterAll(async () => {
  process.env = savedEnv;
  resetEnvForTests();
  await db.$disconnect();
});

beforeEach(async () => {
  await resetDb();
  resetMemoryLimits();
  fakeKlecx.reset();
});

describe("Step 6.5 — Read-aloud cache permissions and navigation", () => {
  it("exposes Operations → Read-aloud cache only to staff with speech.manage", () => {
    const opsNav = navFor(["speech.manage"]).flatMap((g) =>
      g.items.map((i) => i.href)
    );
    const supportNav = navFor(["users.read", "support.read"]).flatMap((g) =>
      g.items.map((i) => i.href)
    );
    expect(opsNav).toContain("/operations/speech-cache");
    expect(supportNav).not.toContain("/operations/speech-cache");
  });

  it("refuses list and delete without speech.manage and audits both refusals", async () => {
    const { actor: support } = await staff(["support"]);
    const beforeReqs = fakeKlecx.requests.length;

    await expect(listSpeechCache(support)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      deleteSpeechCacheEntry(support, {
        key: "c".repeat(64),
        reason: "Trying without permission",
      })
    ).rejects.toMatchObject({ code: "forbidden" });

    // Nothing was sent to Klecx.
    expect(fakeKlecx.requests).toHaveLength(beforeReqs);

    const refusals = await db.adminAuditLog.findMany({
      where: { adminId: support.id, result: "refused" },
      orderBy: { createdAt: "asc" },
    });
    expect(refusals.map((r) => r.action)).toEqual([
      "speech_cache.listed",
      "speech_cache.deleted",
    ]);
  });
});

describe("Step 6.5 — Read-aloud cache listing, filters and deletion", () => {
  it("lists demo entries with totals, daily usage snapshot context, filters and pagination", async () => {
    const { actor: ops } = await staff(["operations"]);
    const all = await listSpeechCache(ops);
    expect(all.items).toHaveLength(3);
    expect(all.totals.entries).toBe(3);
    expect(all.totals.bytes).toBeGreaterThan(0);
    expect(all.totals.seconds).toBeGreaterThan(0);
    // Operations holds costs.read, so daily usage snapshot context is loaded too.
    expect(all.snapshot).not.toBeNull();

    // Filter by key prefix
    const targetKey = all.items[0]!.key;
    const byKey = await listSpeechCache(ops, { key: targetKey.slice(0, 10) });
    expect(byKey.items.map((i) => i.key)).toEqual([targetKey]);

    // Filter by voice ID and by customer-facing "Voice 1" (Zephyr)
    const byVoice = await listSpeechCache(ops, { voice: "Voice 1" });
    expect(byVoice.items).toHaveLength(1);
    expect(byVoice.items[0]!.voiceId).toBe("Zephyr");

    // Pagination
    const page1 = await listSpeechCache(ops, { limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await listSpeechCache(ops, {
      limit: 2,
      cursor: page1.nextCursor!,
    });
    expect(page2.items).toHaveLength(1);
  });

  it("works for a custom role with speech.manage only (without costs.read)", async () => {
    const { actor: owner } = await staff(["owner"], { stepUp: true });
    const role = await createCustomRole(owner, {
      name: "Speech Cache Only",
      permissions: ["speech.manage"],
      creditAdjustLimit: null,
      creditAdjustDailyLimit: null,
      reason: "Testing speech.manage without costs.read",
    });
    const { key: roleKey } = await db.role.findUniqueOrThrow({ where: { id: role.id } });
    const { actor: custom } = await staff([roleKey]);

    const res = await listSpeechCache(custom);
    expect(res.items).toHaveLength(3);
    expect(res.totals.entries).toBe(3);
    expect(res.snapshot).toBeNull();
  });

  it("validates reason and key, deletes the entry in Klecx with idempotency key and audits it", async () => {
    const { actor: ops } = await staff(["operations"]);
    const customKey = "f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f";
    fakeKlecx.addSpeechCacheEntry({
      key: customKey,
      voiceId: "Achird",
      seconds: 9.5,
      bytes: 57_000,
    });
    expect(fakeKlecx.speechCacheEntry(customKey)).toBeDefined();

    // Short reason refused locally
    await expect(
      deleteSpeechCacheEntry(ops, { key: customKey, reason: "no" })
    ).rejects.toMatchObject({ code: "invalid" });

    // Malformed key refused locally
    await expect(
      deleteSpeechCacheEntry(ops, {
        key: "../bad/key",
        reason: "Valid reason here",
      })
    ).rejects.toMatchObject({ code: "invalid" });

    const out = await deleteSpeechCacheEntry(ops, {
      key: customKey,
      reason: "Mispronounced proper noun reported via diagnostic id",
      idempotencyKey: "idem-speech-del-1",
    });
    expect(out.key).toBe(customKey);
    expect(fakeKlecx.speechCacheEntry(customKey)).toBeUndefined();

    // Verify signed token reason and Idempotency-Key reached Klecx
    const lastReq = fakeKlecx.requests.at(-1)!;
    expect(lastReq).toMatchObject({
      method: "DELETE",
      path: `/api/v1/admin/speech-cache/${customKey}`,
      idempotencyKey: "idem-speech-del-1",
      status: 200,
    });
    expect(lastReq.claims?.reason).toBe(
      "Mispronounced proper noun reported via diagnostic id"
    );

    // Backoffice audit row written
    const audit = await db.adminAuditLog.findFirstOrThrow({
      where: {
        adminId: ops.id,
        action: "speech_cache.deleted",
        result: "ok",
      },
    });
    expect(audit).toMatchObject({
      permission: "speech.manage",
      targetType: "speech_cache",
      targetId: customKey,
      reason: "Mispronounced proper noun reported via diagnostic id",
    });
  });

  it("formats speech bytes, durations and voice labels cleanly", () => {
    expect(formatSpeechBytes(0)).toBe("0 B");
    expect(formatSpeechBytes(50_400)).toBe("49.2 KB");
    expect(formatSpeechDuration(8.4)).toBe("8.4 s");
    expect(formatSpeechDuration(125)).toBe("2m 5s");
    expect(voiceDisplayLabel("Achird")).toBe("Voice 25 (Achird)");
    expect(voiceDisplayLabel("CustomVoice")).toBe("CustomVoice");
  });
});
