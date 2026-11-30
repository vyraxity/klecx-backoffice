import { parseEnv } from "@/server/env";

const valid = { APP_ENV: "local", APP_URL: "http://localhost:3200" };

describe("server/env", () => {
  it("accepts the local environment", () => {
    expect(parseEnv(valid)).toMatchObject({ APP_ENV: "local", APP_URL: "http://localhost:3200" });
  });

  it.each(["APP_ENV", "APP_URL"])("refuses to start without %s", (key) => {
    const env: Record<string, string> = { ...valid };
    delete env[key];
    expect(() => parseEnv(env)).toThrow(new RegExp(`${key}`));
  });

  it("refuses an unknown APP_ENV", () => {
    expect(() => parseEnv({ ...valid, APP_ENV: "staging" })).toThrow(/APP_ENV/);
  });

  it("refuses an APP_URL that isn't a web address", () => {
    expect(() => parseEnv({ ...valid, APP_URL: "localhost:3200" })).toThrow(/APP_URL/);
    expect(() => parseEnv({ ...valid, APP_URL: "ftp://example.com" })).toThrow(/APP_URL/);
  });

  it.each(["preview", "production"])("requires https on %s", (appEnv) => {
    expect(() => parseEnv({ APP_ENV: appEnv, APP_URL: "http://backoffice.example.com" })).toThrow(
      /https/
    );
    expect(parseEnv({ APP_ENV: appEnv, APP_URL: "https://backoffice.example.com" }).APP_ENV).toBe(
      appEnv
    );
  });

  it("names every bad variable at once", () => {
    expect(() => parseEnv({})).toThrow(/APP_ENV[\s\S]*APP_URL|APP_URL[\s\S]*APP_ENV/);
  });
});
