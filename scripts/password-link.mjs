#!/usr/bin/env node
// Prints a link to set a new password (docs/runbook.md §5), for the one case
// the console can't handle: the **Owner** forgot their password (nobody can
// act on the Owner's account in the console), or nobody else with
// `admins.manage` can sign in. Everyone else gets the link from Admins → the
// person → "Send a new password link".
//
// Run it only after checking who is asking (a call, not only an email), with
// that environment's DATABASE_URL and APP_URL, by whoever controls the
// environment, and give the link to the person directly:
//
//   node scripts/password-link.mjs --email owner@example.com --reason "Forgot password, checked by call"
//
// The link works once, within 60 minutes, and replaces any earlier link. Two-factor
// stays, so the link alone signs nobody in. Written to admin_audit_log as
// `admin.password_link_sent` with no staff member and metadata `{ by: "script" }`.
//
// Same rules as `createPasswordLink()` in server/services/password-links.ts
// (this script runs without the app's TypeScript, so it repeats them; the
// tests run both). Reads .env.local / .env like the Prisma CLI.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { config as loadEnv } from "dotenv";
import pg from "pg";
import { pgConnectionString } from "../lib/db/pg-connection-string.mjs";
import { uuidv7 } from "./lib/uuidv7.mjs";

loadEnv({ path: [".env.local", ".env"], quiet: true });

const TTL_MINUTES = 60;
const PREFIX = "staff-password:";
const USAGE =
  'Usage: node scripts/password-link.mjs --email person@example.com --reason "why, and how you checked who asked"';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

let values;
try {
  ({ values } = parseArgs({ options: { email: { type: "string" }, reason: { type: "string" } } }));
} catch (err) {
  fail(`${err.message}\n${USAGE}`);
}
const email = (values.email ?? "").trim().toLowerCase();
const reason = (values.reason ?? "").trim();
if (!email) fail(USAGE);
if (reason.length < 3 || reason.length > 500) fail(`--reason needs 3–500 characters.\n${USAGE}`);

const { DATABASE_URL, DIRECT_URL, APP_URL } = process.env;
if (!DATABASE_URL && !DIRECT_URL) fail("DATABASE_URL is not set (the backoffice's database for this environment).");
if (!APP_URL) fail("APP_URL is not set (this backoffice's address, e.g. https://backoffice.klecx.com).");

const client = new pg.Client({ connectionString: pgConnectionString(DIRECT_URL || DATABASE_URL) });
await client.connect();
try {
  await client.query("BEGIN");
  const admin = (await client.query("SELECT id, status FROM admins WHERE email = $1 FOR UPDATE", [email])).rows[0];
  if (!admin) fail(`No staff account has the email ${email}.`);
  if (admin.status !== "ACTIVE") fail(`${email} isn't active (${admin.status}).`);

  await client.query("DELETE FROM verifications WHERE value = $1 AND identifier LIKE $2", [admin.id, `${PREFIX}%`]);
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  const expiresAt = new Date(Date.now() + TTL_MINUTES * 60_000);
  await client.query(
    `INSERT INTO verifications (id, identifier, value, expires_at, updated_at) VALUES ($1, $2, $3, $4, now())`,
    [randomUUID(), `${PREFIX}${hash}`, admin.id, expiresAt]
  );
  await client.query(
    `INSERT INTO admin_audit_log (id, admin_id, action, permission, target_type, target_id, reason, metadata, result)
     VALUES ($1, NULL, 'admin.password_link_sent', NULL, 'admin', $2, $3, $4, 'ok')`,
    [uuidv7(), admin.id, reason, JSON.stringify({ by: "script" })]
  );
  await client.query("COMMIT");
  const link = new URL(`/set-password/${token}`, APP_URL).toString();
  console.log(`✓ Password link created for ${email}. Give it to them directly; it works once, within ${TTL_MINUTES} minutes:`);
  console.log(`\n  ${link}\n`);
  console.log("  They keep their two-factor: after setting the password they sign in with it and their code.");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  fail(`Could not create the link: ${err.message}`);
} finally {
  await client.end();
}
