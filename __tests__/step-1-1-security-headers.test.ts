import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { proxy, config } from "@/proxy";
import { buildCsp, createNonce } from "@/lib/security/headers";

function run(pathname: string) {
  return proxy(
    new NextRequest(new URL(pathname, "https://backoffice-dev.klecx.com"))
  );
}

describe("security headers (proxy.ts)", () => {
  it("runs on every path", () => {
    expect(config.matcher).toEqual(["/:path*"]);
  });

  it.each(["/", "/robots.txt", "/sign-in"])(
    "sets the fixed headers on %s",
    (p) => {
      const res = run(p);
      expect(res.headers.get("x-robots-tag")).toBe(
        "noindex, nofollow, noarchive"
      );
      // Not no-referrer: it makes browsers send `Origin: null`, which breaks server actions.
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
      expect(res.headers.get("strict-transport-security")).toMatch(
        /max-age=63072000/
      );
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
    }
  );

  it("gives pages a CSP with a fresh nonce and no inline or eval scripts", () => {
    const a = run("/").headers.get("content-security-policy")!;
    const b = run("/").headers.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(a)?.[1];
    expect(nonce).toBeTruthy();
    expect(b).not.toContain(nonce);
    const scriptSrc = a.split("; ").find((d) => d.startsWith("script-src "))!;
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("unsafe-inline");
    expect(scriptSrc).not.toContain("unsafe-eval");
    expect(a).toContain("frame-ancestors 'none'");
    expect(a).toContain("object-src 'none'");
    expect(a).toContain("base-uri 'none'");
  });

  it("passes the nonce to the page render", () => {
    const res = run("/");
    const nonce = /'nonce-([^']+)'/.exec(
      res.headers.get("content-security-policy")!
    )?.[1];
    // NextResponse.next({ request: { headers } }) forwards overridden request headers this way.
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  });

  it("locks API answers down and never caches them", () => {
    const res = run("/api/anything");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-middleware-request-x-nonce")).toBeNull();
  });

  it("allows eval only in development", () => {
    expect(buildCsp("n", { dev: true })).toContain("'unsafe-eval'");
    expect(buildCsp("n")).not.toContain("'unsafe-eval'");
  });

  it("makes 128-bit nonces", () => {
    expect(Buffer.from(createNonce(), "base64")).toHaveLength(16);
  });

  it("robots.txt disallows everything", () => {
    const robots = fs.readFileSync(
      path.join(process.cwd(), "public", "robots.txt"),
      "utf8"
    );
    expect(robots).toMatch(/User-agent: \*\s+Disallow: \/\s*$/);
  });
});
