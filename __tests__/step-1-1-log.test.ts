import { Writable } from "node:stream";
import { createLogger, errInfo, maskEmailForLog } from "@/server/log";

function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(JSON.parse(String(chunk)));
      cb();
    },
  });
  return { log: createLogger(stream, "info"), lines };
}

describe("server/log", () => {
  it("writes JSON lines with the app name and level", () => {
    const { log, lines } = capture();
    log.info({ requestId: "r1", adminId: "a1" }, "hello");
    expect(lines[0]).toMatchObject({
      app: "klecx-backoffice",
      level: "info",
      msg: "hello",
      requestId: "r1",
    });
  });

  it("redacts secrets and content, top level and one level down", () => {
    const { log, lines } = capture();
    log.info(
      {
        password: "hunter2",
        token: "t",
        authorization: "Backoffice eyJ",
        prompt: "private words",
        req: { cookie: "s=1", body: "{...}", secret: "x", totpCode: "123456" },
      },
      "x"
    );
    const out = JSON.stringify(lines[0]);
    for (const leaked of [
      "hunter2",
      "eyJ",
      "private words",
      "s=1",
      "{...}",
      "123456",
    ]) {
      expect(out).not.toContain(leaked);
    }
    expect(lines[0]).toMatchObject({
      password: "[redacted]",
      req: { cookie: "[redacted]" },
    });
  });

  it("masks emails", () => {
    const { log, lines } = capture();
    log.info(
      { email: "ada@example.com", admin: { email: "bo@vyraxity.com" } },
      "x"
    );
    expect(lines[0]).toMatchObject({
      email: "a***@example.com",
      admin: { email: "b***@vyraxity.com" },
    });
    expect(maskEmailForLog(42)).toBe("[redacted]");
  });

  it("reduces errors to name, code and a short message", () => {
    const err = Object.assign(new Error("x".repeat(500)), {
      code: "P2002",
      meta: { secret: 1 },
    });
    expect(errInfo(err)).toEqual({
      name: "Error",
      code: "P2002",
      message: "x".repeat(300),
    });
    expect(errInfo("boom")).toEqual({ name: "string_error" });
    const { log, lines } = capture();
    log.error({ err }, "failed");
    expect(lines[0]).toMatchObject({ err: { name: "Error", code: "P2002" } });
    expect(JSON.stringify(lines[0])).not.toContain("meta");
  });
});
