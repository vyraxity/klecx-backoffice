import "@testing-library/jest-dom";

// Dummy values, not secrets. CI sets DATABASE_URL to its Postgres service; a
// cloud session uses the local cluster on port 55432 (CLAUDE.md, "Commands").
process.env.APP_ENV ??= "local";
process.env.APP_URL ??= "http://localhost:3200";
process.env.BETTER_AUTH_SECRET ??= "test-dummy-auth-secret-at-least-32-chars!";
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@localhost:55432/backoffice_ci";
