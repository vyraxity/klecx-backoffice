import { isAllowedAdminEmail, normalizeEmail } from "@/lib/auth/email-domains";
import { manualEntryKey, normalizeTotpCode } from "@/lib/auth/two-factor";

describe("isAllowedAdminEmail", () => {
  it("allows any address when the list is empty", () => {
    expect(isAllowedAdminEmail("a@gmail.com", [])).toBe(true);
  });
  it("allows only the listed domains, exactly", () => {
    const list = ["vyraxity.com"];
    expect(isAllowedAdminEmail("a@vyraxity.com", list)).toBe(true);
    expect(isAllowedAdminEmail("A@VYRAXITY.COM", list)).toBe(true);
    expect(isAllowedAdminEmail("a@sub.vyraxity.com", list)).toBe(false);
    expect(isAllowedAdminEmail("a@vyraxity.com.evil.io", list)).toBe(false);
    expect(isAllowedAdminEmail("vyraxity.com", list)).toBe(false);
  });
  it("normalizes emails", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com");
  });
});

describe("two-factor helpers", () => {
  it("groups the key for typing and cleans codes", () => {
    expect(manualEntryKey("otpauth://totp/x?secret=ABCDEFGHIJ&issuer=y")).toBe(
      "ABCD EFGH IJ"
    );
    expect(manualEntryKey("not a uri")).toBe("");
    expect(normalizeTotpCode("123 456")).toBe("123456");
  });
});
