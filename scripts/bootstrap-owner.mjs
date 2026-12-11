#!/usr/bin/env node
// Creates the Owner's invitation and prints its link (guide Step 1.2). Run it
// once per environment, with that environment's DATABASE_URL and APP_URL:
//
//   node scripts/bootstrap-owner.mjs --email you@example.com
//
// Refuses when an Owner already exists (someone holds the `owner` role) or is
// invited (a pending Owner invitation that hasn't expired). Accepting the link
// gives the `owner` role (admin_roles). The link is valid 48 hours
// and is printed only here: it is never stored (only its SHA-256 is).
//
// Same rules as `createInvitation()` in server/services/invitations.ts (this
// script runs without the app's TypeScript, so it repeats them; the tests run
// both). Reads .env.local / .env like the Prisma CLI.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { config as loadEnv } from "dotenv";
import pg from "pg";
import { pgConnectionString } from "../lib/db/pg-connection-string.mjs";

loadEnv({ path: [".env.local", ".env"], quiet: true });

const INVITATION_TTL_HOURS = 48;

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

let email;
try {
  ({ values: { email } } = parseArgs({ options: { email: { type: "string" } } }));
} catch (err) {
  fail(err.message);
}
email = (email ?? "").trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Usage: node scripts/bootstrap-owner.mjs --email you@example.com");

const { DATABASE_URL, DIRECT_URL, APP_URL } = process.env;
if (!DATABASE_URL && !DIRECT_URL) fail("DATABASE_URL is not set (the backoffice's database for this environment).");
if (!APP_URL) fail("APP_URL is not set (this backoffice's address, e.g. https://backoffice-dev.klecx.com).");

const allowed = (process.env.ALLOWED_ADMIN_EMAIL_DOMAINS ?? "")
  .split(",")
  .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
  .filter(Boolean);
if (allowed.length > 0 && !allowed.includes(email.slice(email.lastIndexOf("@") + 1))) {
  fail(`${email} isn't on an allowed domain (ALLOWED_ADMIN_EMAIL_DOMAINS: ${allowed.join(", ")}).`);
}

const client = new pg.Client({ connectionString: pgConnectionString(DIRECT_URL || DATABASE_URL) });
await client.connect();
try {
  await client.query("BEGIN");
  // One bootstrap at a time.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('backoffice:bootstrap-owner'))");
  // The same lock as acceptInvitation() and ownership transfers.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('backoffice:owner'))");
  const owner = await client.query(
    `SELECT 1 FROM admin_roles WHERE role_id = 'owner'
     UNION ALL
     SELECT 1 FROM admin_invitations
      WHERE 'owner' = ANY(role_keys) AND revoked_at IS NULL
        AND accepted_at IS NULL AND expires_at > now()
      LIMIT 1`
  );
  if (owner.rowCount > 0) {
    await client.query("ROLLBACK");
    fail("An Owner already exists or has a pending invitation. Ownership moves only by transfer (Admins page).");
  }
  const existing = await client.query("SELECT id, status FROM admins WHERE email = $1", [email]);
  let adminId = existing.rows[0]?.id;
  if (existing.rows[0] && existing.rows[0].status !== "INVITED") {
    await client.query("ROLLBACK");
    fail(`${email} is already a staff account.`);
  }
  if (!adminId) {
    adminId = randomUUID();
    await client.query(
      `INSERT INTO admins (id, email, name, status, updated_at) VALUES ($1, $2, '', 'INVITED', now())`,
      [adminId, email]
    );
  }
  await client.query(
    `UPDATE admin_invitations SET revoked_at = now()
      WHERE email = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
    [email]
  );
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000);
  await client.query(
    `INSERT INTO admin_invitations (id, email, token_hash, admin_id, role_keys, expires_at)
     VALUES ($1, $2, $3, $4, ARRAY['owner'], $5)`,
    [randomUUID(), email, tokenHash, adminId, expiresAt]
  );
  await client.query("COMMIT");

  const link = new URL(`/invitation/${token}`, APP_URL).toString();
  console.log(`✓ Owner invitation created for ${email}.`);
  console.log(`  Open this link within ${INVITATION_TTL_HOURS} hours (it works once):`);
  console.log(`\n  ${link}\n`);
  console.log("  Then set your name and password, and set up two-factor with an authenticator app.");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  fail(`Could not create the invitation: ${err.message}`);
} finally {
  await client.end();
}
