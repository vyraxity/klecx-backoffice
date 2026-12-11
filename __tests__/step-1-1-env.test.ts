import { parseEnv } from "@/server/env";

const valid = {
  APP_ENV: "local",
  APP_URL: "http://localhost:3200",
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(32),
};
// What preview and production also need (Step 1.2). Dummy values.
const deployed = {
  RESEND_API_KEY: "re_dummy",
  EMAIL_FROM: "Klecx Backoffice <bo@example.com>",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "dummy-token-123",
};

describe("server/env", () => {
  it("accepts the local environment", () => {
    expect(parseEnv(valid)).toMatchObject({
      APP_ENV: "local",
      APP_URL: "http://localhost:3200",
    });
  });

  it.each(["APP_ENV", "APP_URL", "DATABASE_URL", "BETTER_AUTH_SECRET"])(
    "refuses to start without %s",
    (key) => {
      const env: Record<string, string> = { ...valid };
      delete env[key];
      expect(() => parseEnv(env)).toThrow(new RegExp(`${key}`));
    }
  );

  it("refuses an unknown APP_ENV", () => {
    expect(() => parseEnv({ ...valid, APP_ENV: "staging" })).toThrow(/APP_ENV/);
  });

  it("refuses an APP_URL that isn't a web address", () => {
    expect(() => parseEnv({ ...valid, APP_URL: "localhost:3200" })).toThrow(
      /APP_URL/
    );
    expect(() => parseEnv({ ...valid, APP_URL: "ftp://example.com" })).toThrow(
      /APP_URL/
    );
  });

  it.each(["preview", "production"])("requires https on %s", (appEnv) => {
    expect(() =>
      parseEnv({
        ...valid,
        ...deployed,
        APP_ENV: appEnv,
        APP_URL: "http://bo.example.com",
      })
    ).toThrow(/https/);
    expect(
      parseEnv({
        ...valid,
        ...deployed,
        APP_ENV: appEnv,
        APP_URL: "https://bo.example.com",
      }).APP_ENV
    ).toBe(appEnv);
  });

  it.each(["preview", "production"])(
    "requires email and rate-limit settings on %s",
    (appEnv) => {
      const base = {
        ...valid,
        ...deployed,
        APP_ENV: appEnv,
        APP_URL: "https://bo.example.com",
      };
      for (const key of Object.keys(deployed)) {
        const env: Record<string, string> = { ...base };
        delete env[key];
        expect(() => parseEnv(env)).toThrow(new RegExp(`${key}: is required`));
      }
    }
  );

  it("doesn't need them locally", () => {
    const env = parseEnv(valid);
    expect(env.RESEND_API_KEY).toBeUndefined();
    expect(env.UPSTASH_REDIS_REST_URL).toBeUndefined();
  });

  it("refuses a short auth secret and a non-postgres database URL", () => {
    expect(() => parseEnv({ ...valid, BETTER_AUTH_SECRET: "short" })).toThrow(
      /BETTER_AUTH_SECRET/
    );
    expect(() => parseEnv({ ...valid, DATABASE_URL: "mysql://x" })).toThrow(
      /DATABASE_URL/
    );
  });

  it("reads ALLOWED_ADMIN_EMAIL_DOMAINS as a lower-case list", () => {
    expect(parseEnv(valid).ALLOWED_ADMIN_EMAIL_DOMAINS).toEqual([]);
    expect(
      parseEnv({
        ...valid,
        ALLOWED_ADMIN_EMAIL_DOMAINS: " Vyraxity.com, @klecx.com ,,",
      }).ALLOWED_ADMIN_EMAIL_DOMAINS
    ).toEqual(["vyraxity.com", "klecx.com"]);
  });

  it("names every bad variable at once", () => {
    expect(() => parseEnv({})).toThrow(
      /APP_ENV[\s\S]*APP_URL|APP_URL[\s\S]*APP_ENV/
    );
  });
});
