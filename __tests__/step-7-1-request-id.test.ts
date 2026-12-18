import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

/**
 * Guide Step 7.1 — the request id that goes into the audit log, the logs and
 * Klecx's audit rows is made by the server: a browser can't choose it or
 * replay an earlier one (`proxy.ts` replaces any `x-request-id` it sends).
 */
describe("Step 7.1 — request ids", () => {
  it("replaces a request id the browser sent with a fresh one", () => {
    const res = proxy(
      new NextRequest(new URL("/people", "https://backoffice-dev.klecx.com"), {
        headers: { "x-request-id": "chosen-by-the-client" },
      })
    );
    const forwarded = res.headers.get("x-middleware-request-x-request-id");
    expect(forwarded).toMatch(/^[0-9a-f-]{36}$/);
    expect(forwarded).not.toBe("chosen-by-the-client");
    expect(res.headers.get("x-request-id")).toBe(forwarded);
  });

  it("gives every request its own id", () => {
    const ids = [1, 2, 3].map((n) =>
      proxy(new NextRequest(new URL(`/api/x${n}`, "https://backoffice-dev.klecx.com"))).headers.get("x-request-id")
    );
    expect(new Set(ids).size).toBe(3);
  });
});
